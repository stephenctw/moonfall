"""Deterministic game transitions. Registry applies each to a private copy."""

from dataclasses import dataclass, field

from infrastructure.validation import binary, require

from .crypto import (
    decrypt,
    draw_commitment,
    drawn_leader,
    drawn_moderator,
    private,
    public,
)
from .rewards import VERSIONS
from .rules import (
    ACTION_SECONDS,
    GRACE,
    MAX_REVOTES,
    MIN_BALLOT_SECONDS,
    PACK_ROUND_SECONDS,
    PACK_SEATS,
    ROUND_SECONDS,
    Phase,
    Stage,
)


@dataclass
class Game:
    id: str
    moderator: str
    stake: int
    fee: int = 0
    capacity: int = 6
    discussion: int = 0
    roster: list[str] = field(default_factory=list)
    vote_opens: int = 0
    stage: Stage = Stage.HUNT
    hunt_turn: int = 0
    orders: dict = field(default_factory=dict)
    visions: dict = field(default_factory=dict)
    fallen: list = field(default_factory=list)
    draw_commits: dict = field(default_factory=dict)
    seeds: dict = field(default_factory=dict)
    revotes: int = 0
    tiebreak: dict = field(default_factory=dict)
    legacy_ties: bool = False
    keys: dict = field(default_factory=dict)
    alive: list = field(default_factory=list)
    phase: Phase = Phase.LOBBY
    turn: int = 0
    deadline: int = 0
    due: int = 0
    round_deadline: int = 0
    capped: bool = False
    round: int = 0
    roles: dict = field(default_factory=dict)
    confirmed: list = field(default_factory=list)
    moves: dict = field(default_factory=dict)
    interruption: dict = field(default_factory=dict)
    votes: dict = field(default_factory=dict)
    candidates: list = field(default_factory=list)
    victim: str = ""
    eliminated_at: Phase | None = None
    legacy_reveals: int = 0
    history: list = field(default_factory=list)
    result: dict = field(default_factory=dict)
    versions: dict = field(default_factory=lambda: VERSIONS.copy())
    challenges: list = field(default_factory=list)

    @property
    def seats(self):
        return [p for p in self.keys if p != self.moderator]

    def locked(self, actor):
        if actor not in self.keys:
            return 0
        return self.stake * (
            5 if actor == self.moderator and not self.draw_commits else 1
        )

    def transition(self, phase, now):
        # Never put a new ballot at risk when the round cannot fit a
        # meaningful response window. An elimination still needs a victory check.
        if (
            phase == Phase.VOTE
            and self.round_deadline
            and self.round_deadline - now < MIN_BALLOT_SECONDS
        ):
            self.interruption = {"status": "incomplete", "missing": "ballot window"}
            phase = Phase.AUDIT
        self.vote_opens = 0
        if phase == Phase.VOTE and not self.revotes and self.discussion:
            self.vote_opens = now + self.discussion
            self.round_deadline = max(
                self.round_deadline, self.vote_opens + MIN_BALLOT_SECONDS
            )
        self.phase = phase
        self.turn += 1
        self.capped = False
        if phase in (Phase.AUDIT, Phase.CLOSED):
            self.round_deadline = 0
        if phase == Phase.CLOSED:
            self.deadline = self.due = 0
            return
        if phase == Phase.NIGHT and self.stage == Stage.HUNT:
            self.hunt_turn = self.turn
            self.round_deadline = now + (
                PACK_ROUND_SECONDS if self.capacity == PACK_SEATS else ROUND_SECONDS
            )
        self.due = (self.vote_opens or now) + ACTION_SECONDS[phase]
        self.deadline = self.due + (0 if phase == Phase.LOBBY else GRACE)
        if (
            phase != Phase.CHECK
            and self.round_deadline
            and self.round_deadline < self.deadline
        ):
            self.capped = True
            self.deadline = self.round_deadline
            self.due = self.deadline - GRACE

    @property
    def pending(self):
        match self.phase:
            case Phase.DEAL | Phase.RESOLVE | Phase.AUDIT:
                return [self.moderator]
            case Phase.CHECK:
                return [
                    self.victim if self.turn <= self.legacy_reveals else self.moderator
                ]
            case Phase.DRAW:
                submitted = self.seeds
            case Phase.CONFIRM:
                submitted = self.confirmed
            case Phase.NIGHT:
                submitted = self.moves
            case Phase.VOTE:
                submitted = self.votes
            case _:
                return []
        return [actor for actor in self.alive if actor not in submitted]

    def penalties(self):
        return {p: self.locked(p) for p in self.pending if self.locked(p)}

    def timeout(self, now):
        require(
            self.phase != Phase.CLOSED and now >= self.deadline,
            "Deadline has not passed",
        )
        return {
            "status": "incomplete",
            "missing": self.phase,
            "timeout": "round" if self.capped else "turn",
            "deadline": self.deadline,
            "pending": self.pending,
            "penalties": self.penalties(),
        }

    def expire(self, now):
        report = self.timeout(now)
        if self.roles and self.phase != Phase.AUDIT:
            self.interruption = report
            self.transition(Phase.AUDIT, self.deadline)
        else:
            self.result = report

    def eliminate(self, target, now):
        require(target in self.alive, "Invalid victim")
        if self.capacity == PACK_SEATS and self.phase == Phase.VOTE:
            # Every ballot has the same response window, including non-Hunters.
            self.victim = target
            self.round_deadline = max(
                self.round_deadline,
                now
                + ACTION_SECONDS[Phase.NIGHT]
                + ACTION_SECONDS[Phase.RESOLVE]
                + 2 * GRACE,
            )
            self.fallen = []
            self.stage = Stage.BALLOT
            self.moves = {}
            self.transition(Phase.NIGHT, now)
            return
        self.alive.remove(target)
        self.eliminated_at = self.phase
        self.victim = target
        self.fallen = [target]
        self.transition(Phase.CHECK, now)

    def count_votes(self, now):
        counts = {p: list(self.votes.values()).count(p) for p in self.candidates}
        highest = max(counts.values())
        self.candidates = [p for p, n in counts.items() if n == highest]
        self.votes = {}
        if len(self.candidates) == 1:
            self.eliminate(self.candidates[0], now)
            return

        if self.legacy_ties:
            # Preserve historical results when replaying older practice journals.
            if self.revotes == MAX_REVOTES:
                self.interruption = {
                    "status": "incomplete",
                    "missing": "decisive ballot",
                }
                self.transition(Phase.AUDIT, now)
                return
        else:
            while len(self.candidates) > 3:
                # A 1-1-1-1 vote. One leader leaves the ballot, never the village.
                self.candidates.remove(drawn_leader(self, "shortlist"))
            if not self.revotes:
                # Every tied first ballot earns at least one meaningful runoff.
                self.round_deadline = max(self.round_deadline, now + MIN_BALLOT_SECONDS)
            if (
                self.revotes >= MAX_REVOTES
                or self.round_deadline - now < MIN_BALLOT_SECONDS
            ):
                selected = drawn_leader(self, "elimination")
                self.tiebreak = {
                    "turn": self.turn,
                    "candidates": self.candidates.copy(),
                    "selected": selected,
                }
                self.eliminate(selected, now)
                return
        self.revotes += 1
        self.transition(Phase.VOTE, now)

    def play(self, actor, action, value, now):
        mod = actor == self.moderator
        match self.phase, action:
            case Phase.LOBBY, "join":
                require(
                    not self.roster or actor in self.roster,
                    "Seat reserved for another wallet",
                )
                # Only pre-upgrade practice journals have a moderator in the lobby.
                if not self.moderator:
                    require(isinstance(value, dict) and set(value) == {"key", "commit"})
                    binary(value["commit"], 32)
                    self.draw_commits[actor] = value["commit"]
                    value = value["key"]
                require(
                    actor not in self.keys and value not in self.keys.values(),
                    "Duplicate seat",
                )
                public(value)
                self.keys[actor] = value
                if not mod:
                    self.alive.append(actor)
                if len(self.keys) == self.capacity:
                    self.transition(Phase.DEAL if self.moderator else Phase.DRAW, now)
            case Phase.DRAW, "draw":
                require(actor in self.keys and actor not in self.seeds)
                require(
                    draw_commitment(self.id, actor, value) == self.draw_commits[actor],
                    "Wrong draw opening",
                )
                self.seeds[actor] = value
                if len(self.seeds) == self.capacity:
                    self.moderator = drawn_moderator(self.id, self.keys, self.seeds)
                    self.alive = self.seats
                    self.transition(Phase.DEAL, now)
            case Phase.DEAL, "deal":
                require(
                    mod
                    and isinstance(value, dict)
                    and sorted(value) == sorted(self.alive)
                )
                for box in value.values():
                    binary(box, 29)
                self.roles = value
                self.transition(Phase.CONFIRM, now)
            case Phase.CONFIRM, "confirm":
                require(actor in self.alive and actor not in self.confirmed)
                self.confirmed.append(actor)
                if len(self.confirmed) == self.capacity - 1:
                    self.round = 1
                    self.transition(Phase.NIGHT, now)
            case Phase.NIGHT, "move":
                require(actor in self.alive and actor not in self.moves)
                binary(value, 29)
                self.moves[actor] = value
                if len(self.moves) == len(self.alive):
                    self.transition(Phase.RESOLVE, now)
            case Phase.RESOLVE, "kill":
                require(mod)
                if self.capacity == 6:
                    self.eliminate(value, now)
                else:
                    self.resolve_pack(value, now)
            case Phase.VOTE, "vote":
                require(now >= self.vote_opens, "Discussion is still open")
                require(
                    actor in self.alive
                    and actor not in self.votes
                    and isinstance(value, str)
                    and value in self.candidates,
                    "Invalid voter or candidate",
                )
                self.votes[actor] = value
                if len(self.votes) == len(self.alive):
                    self.count_votes(now)
            case Phase.CHECK, "check" | "reveal":
                if self.turn <= self.legacy_reveals:
                    # Replay pre-upgrade practice transcripts only.
                    require(action == "reveal" and actor == self.victim)
                    key = private(value, self.keys[actor])
                    role = decrypt(
                        key,
                        self.keys[self.moderator],
                        f"{self.id}:role:{actor}",
                        self.roles[actor],
                    )
                    finish = role != "V" or len(self.alive) <= 2
                else:
                    require(
                        action == "check" and mod and value in ("continue", "finish")
                    )
                    finish = value == "finish"
                    require(finish or len(self.alive) > 2, "Game must end at parity")
                if finish:
                    self.transition(Phase.AUDIT, now)
                elif self.eliminated_at == Phase.RESOLVE:
                    self.revotes = 0
                    self.candidates = self.alive.copy()
                    self.transition(Phase.VOTE, now)
                else:
                    self.moves = {}
                    self.stage = Stage.HUNT
                    self.round += 1
                    self.transition(Phase.NIGHT, now)
            case _:
                raise ValueError("Action unavailable in this phase")

    def resolve_pack(self, value, now):
        """Validate public envelopes here. Replay alone can verify the contents."""
        tag = f"{self.stage}:{self.round}"
        self.orders[tag] = self.moves
        next_stage = {Stage.HUNT: Stage.POTION, Stage.POTION: Stage.SHOT}.get(
            self.stage
        )
        if next_stage:
            require(isinstance(value, dict) and sorted(value) == sorted(self.alive))
            for box in value.values():
                binary(box, 29)
            self.visions[tag] = value
            self.stage = next_stage
            self.moves = {}
            self.transition(Phase.NIGHT, now)
            return
        ballot = self.stage == Stage.BALLOT
        require(
            isinstance(value, list)
            and len(value) <= (2 if ballot else 3)
            and value == [p for p in self.alive if p in value]
            and (not ballot or self.victim in value)
        )
        self.fallen = value
        if not ballot:
            self.victim = value[0] if value else ""
        self.eliminated_at = Phase.VOTE if ballot else Phase.RESOLVE
        self.alive = [p for p in self.alive if p not in value]
        self.transition(Phase.CHECK, now)
