"""Deterministic game transitions. Registry applies each to a private copy."""

from dataclasses import dataclass, field
from enum import StrEnum, auto

from .crypto import ballot, binary, decrypt, private, public, require


class Phase(StrEnum):
    LOBBY = auto()
    DEAL = auto()
    CONFIRM = auto()
    NIGHT = auto()
    RESOLVE = auto()
    VOTE = auto()
    OPEN = auto()
    REVEAL = auto()
    AUDIT = auto()
    CLOSED = auto()


# All times are seconds on the input clock. Concurrent actors get the same
# window, regardless of submission order.
ROUND_SECONDS = 600
GRACE = 30
ACTION_SECONDS = {
    Phase.LOBBY: 1800,
    Phase.DEAL: 120,
    Phase.CONFIRM: 120,
    Phase.NIGHT: 120,
    Phase.RESOLVE: 120,
    Phase.VOTE: 180,
    Phase.OPEN: 60,
    Phase.REVEAL: 120,
    Phase.AUDIT: 300,
}


@dataclass
class Game:
    id: str
    moderator: str
    stake: int
    fee: int = 0
    revotes: int = 0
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
    commitments: dict = field(default_factory=dict)
    interruption: dict = field(default_factory=dict)
    votes: dict = field(default_factory=dict)
    candidates: list = field(default_factory=list)
    victim: str = ""
    eliminated_at: Phase | None = None
    revealed: dict = field(default_factory=dict)
    winner: str = ""
    history: list = field(default_factory=list)
    result: dict = field(default_factory=dict)
    challenges: list = field(default_factory=list)

    @property
    def seats(self):
        return list(self.keys)[1:]

    def transition(self, phase, now):
        self.phase = phase
        self.turn += 1
        self.capped = False
        if phase in (Phase.AUDIT, Phase.CLOSED):
            self.round_deadline = 0
        if phase == Phase.CLOSED:
            self.deadline = self.due = 0
            return
        if phase == Phase.NIGHT:
            self.round_deadline = now + ROUND_SECONDS
        self.due = now + ACTION_SECONDS[phase]
        self.deadline = self.due + (0 if phase == Phase.LOBBY else GRACE)
        if self.round_deadline and self.round_deadline < self.deadline:
            self.capped = True
            self.deadline = self.round_deadline
            self.due = min(self.due, self.deadline)

    @property
    def pending(self):
        match self.phase:
            case Phase.DEAL | Phase.RESOLVE | Phase.AUDIT:
                return [self.moderator]
            case Phase.REVEAL:
                return [self.victim]
            case Phase.CONFIRM:
                submitted = self.confirmed
            case Phase.NIGHT:
                submitted = self.moves
            case Phase.VOTE:
                submitted = self.commitments
            case Phase.OPEN:
                submitted = self.votes
            case _:
                return []
        return [actor for actor in self.alive if actor not in submitted]

    def penalties(self, *, preview=False):
        pending = self.pending
        # An entirely silent simultaneous turn may reflect a shared outage.
        simultaneous = self.phase in (
            Phase.CONFIRM,
            Phase.NIGHT,
            Phase.VOTE,
            Phase.OPEN,
        )
        if not preview and simultaneous and pending == self.alive:
            return {}
        if self.capped or not pending:
            return {}
        if self.phase == Phase.AUDIT:
            amount = 5 * self.stake
        elif self.phase in (Phase.DEAL, Phase.RESOLVE, Phase.REVEAL, Phase.OPEN):
            amount = self.stake
        else:
            amount = self.stake // 4
        return {p: amount for p in pending if amount}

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
            self.transition(Phase.AUDIT, now)
        else:
            self.result = report

    def eliminate(self, target, now):
        require(target in self.alive, "Invalid victim")
        self.alive.remove(target)
        self.eliminated_at = self.phase
        self.victim = target
        self.transition(Phase.REVEAL, now)

    def play(self, actor, action, value, now):
        mod = actor == self.moderator
        match self.phase, action:
            case Phase.LOBBY, "join":
                require(
                    actor not in self.keys and value not in self.keys.values(),
                    "Duplicate seat",
                )
                public(value)
                self.keys[actor] = value
                if not mod:
                    self.alive.append(actor)
                if len(self.alive) == 5:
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
                if len(self.confirmed) == 5:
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
                self.eliminate(value, now)
            case Phase.VOTE, "commit":
                require(actor in self.alive and actor not in self.commitments)
                binary(value, 32)
                self.commitments[actor] = value
                if len(self.commitments) == len(self.alive):
                    self.transition(Phase.OPEN, now)
            case Phase.OPEN, "vote":
                require(isinstance(value, dict) and set(value) == {"target", "salt"})
                target = value["target"]
                require(
                    actor in self.alive
                    and actor not in self.votes
                    and target in self.candidates
                    and self.commitments[actor]
                    == ballot(self.id, self.turn - 1, actor, target, value["salt"])
                )
                self.votes[actor] = target
                if len(self.votes) == len(self.alive):
                    counts = {
                        p: list(self.votes.values()).count(p) for p in self.candidates
                    }
                    self.candidates = [
                        p for p, n in counts.items() if n == max(counts.values())
                    ]
                    self.votes = {}
                    self.commitments = {}
                    if len(self.candidates) == 1:
                        self.eliminate(self.candidates[0], now)
                    else:
                        if self.revotes == 3:
                            self.interruption = {
                                "status": "incomplete",
                                "missing": "decisive ballot",
                            }
                            self.transition(Phase.AUDIT, now)
                        else:
                            self.revotes += 1
                            self.transition(Phase.VOTE, now)
            case Phase.REVEAL, "reveal":
                require(actor == self.victim)
                key = private(value, self.keys[actor])
                role = decrypt(
                    key,
                    self.keys[self.moderator],
                    f"{self.id}:role:{actor}",
                    self.roles[actor],
                )
                self.revealed[actor] = role
                if role != "V" or len(self.alive) <= 2:
                    self.winner = {"W": "village", "V": "wolf"}.get(role, "")
                    self.transition(Phase.AUDIT, now)
                elif self.eliminated_at == Phase.RESOLVE:
                    self.candidates = self.alive.copy()
                    self.transition(Phase.VOTE, now)
                else:
                    self.moves = {}
                    self.round += 1
                    self.transition(Phase.NIGHT, now)
            case _:
                raise ValueError("Action unavailable in this phase")
