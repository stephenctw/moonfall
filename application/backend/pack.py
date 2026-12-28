"""Rules for the optional nine-seat table."""

from dataclasses import dataclass
from hashlib import sha256

from .crypto import decrypt
from .rules import NOOP, Stage


def assignment(game, secret):
    fields = ["moonfall-pack-v1", game.id, secret]
    for p in game.seats:
        fields.extend((p, game.keys[p]))
    pool = game.seats
    roles = {}
    for i, role in enumerate("WWSCHVVV"):
        digest = sha256(":".join([*fields, str(i)]).encode()).digest()
        roles[pool.pop(int.from_bytes(digest, "big") % len(pool))] = role
    return roles


def card(game, roles, actor):
    """The other wolf's seat fits in the same one-byte envelope as any role."""
    if roles[actor] == "W":
        return str(
            next(i for i, p in enumerate(game.seats) if roles[p] == "W" and p != actor)
        )
    return roles[actor]


@dataclass
class Night:
    """Private effects that expire after a single resolution."""

    prey: str | None = None
    poisoned: str | None = None
    shot: str | None = None
    scan: str | None = None

    def hunted(self, actor):
        return self.prey == actor and self.poisoned != actor

    def casualties(self, game):
        # Never expose the order of kills or duplicate a victim.
        victims = (
            {game.victim, self.shot}
            if game.stage == Stage.BALLOT
            else {self.prey, self.poisoned, self.shot}
        )
        return [p for p in game.alive if p in victims]


class PackAudit:
    """Replay decrypted orders in InputBox order. Only potion stock persists."""

    def __init__(self, roles, key):
        self.roles = roles
        self.key = key
        self.heal = self.poison = True
        self.night = Night()

    def order(self, game, actor, box):
        context = f"{game.id}:move:{game.stage}:{game.round}:{actor}"
        raw = decrypt(self.key, game.keys[actor], context, box)
        self.last_order = raw
        return self.apply(game, actor, raw)

    def apply(self, game, actor, raw):
        seats = game.seats
        target = seats[int(raw)] if len(raw) == 1 and raw in "01234567" else None
        other = target in game.alive and target != actor
        match game.stage, self.roles[actor]:
            case Stage.HUNT, "W":
                if target not in game.alive:
                    return False
                # A later valid order is still required but never overrides the first.
                self.night.prey = self.night.prey or target
                return True
            case Stage.HUNT, "S":
                if other:
                    self.night.scan = target
                return other
            case Stage.POTION, "C":
                if (
                    raw == "+"
                    and self.heal
                    and self.night.prey
                    and self.night.prey != actor
                ):
                    self.heal = False
                    self.night.prey = None
                    return True
                if other and self.poison:
                    self.poison = False
                    self.night.poisoned = target
                    return True
            case Stage.SHOT, "H" if other and self.night.hunted(actor):
                self.night.shot = target
                return True
            case Stage.BALLOT, "H" if other and game.victim == actor:
                self.night.shot = target
                return True
        return raw == NOOP

    def report(self, game, actor):
        match game.stage, self.roles[actor]:
            case Stage.HUNT, "S" if self.night.scan:
                return "W" if self.roles[self.night.scan] == "W" else "V"
            case Stage.HUNT, "C" if self.heal and self.night.prey:
                return str(game.seats.index(self.night.prey))
            case Stage.POTION, "H" if self.night.hunted(actor):
                return "+"
        return NOOP

    def resolve(self, game, value):
        if game.stage in (Stage.SHOT, Stage.BALLOT):
            expected = self.night.casualties(game)
            self.night = Night()
            return None if value == expected else {"reason": "Wrong casualties"}
        for actor in game.alive:
            context = f"{game.id}:report:{game.stage}:{game.round}:{actor}"
            actual = decrypt(self.key, game.keys[actor], context, value[actor])
            if actual != self.report(game, actor):
                return {"reason": "Invalid private report"}
        return None
