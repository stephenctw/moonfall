"""Rebuild the public game and check private orders against their original boxes."""

from dataclasses import asdict

from infrastructure.validation import require

from .crypto import decrypt, drawn_wolf, private
from .game import Game, Phase
from .pack import PackAudit, assignment, card
from .rules import NOOP, PACK_SEATS, winning_side


def replay_start(game):
    require(game.history, "Missing game history")
    replay = Game(
        game.id, "" if game.draw_commits else game.moderator, game.stake, game.fee
    )
    replay.versions = game.versions.copy()
    replay.capacity = game.capacity
    replay.roster = game.roster
    replay.discussion = game.discussion
    replay.legacy_ties = game.legacy_ties
    replay.legacy_reveals = game.legacy_reveals
    replay.transition(Phase.LOBBY, game.history[0]["time"])
    return replay


def ordered_events(replay, events):
    previous = 0
    for event in events:
        require(
            event["turn"] == replay.turn
            and previous <= event["time"]
            and (event["action"] == "timeout" or event["time"] < replay.deadline)
            and not replay.result,
            "Invalid replay order",
        )
        previous = event["time"]
        yield event


class ClassicAudit:
    """Classic has one legal hunt per night and no private reports."""

    def __init__(self, roles, key):
        self.roles = roles
        self.key = key
        self.target = None

    def order(self, game, actor, box):
        context = f"{game.id}:move:{game.round}:{actor}"
        raw = decrypt(self.key, game.keys[actor], context, box)
        self.last_order = raw
        if self.roles[actor] != "W":
            return raw == NOOP
        target = game.seats[int(raw)] if len(raw) == 1 and raw in "01234" else None
        if target not in game.alive or target == actor:
            return False
        self.target = target
        return True

    def resolve(self, game, value):
        target, self.target = self.target, None
        if target and target != value:
            return {"reason": "Wrong victim", "expected": target, "actual": value}
        return None


def open_deal(game, secret):
    mod = game.moderator
    key = private(secret, game.keys[mod])
    roles = {
        p: decrypt(key, game.keys[p], f"{game.id}:role:{p}", box)
        for p, box in game.roles.items()
    }
    violations = []
    if game.capacity == PACK_SEATS:
        expected = assignment(game, secret)
        if roles != {p: card(game, expected, p) for p in game.seats}:
            violations.append(
                {"actor": mod, "reason": "Wrong role assignment", "turn": 3}
            )
        return PackAudit(expected, key), violations
    if sorted(roles.values()) != ["V"] * 4 + ["W"]:
        violations.append(
            {"actor": mod, "reason": "Invalid role distribution", "turn": 1}
        )
    elif roles[drawn_wolf(game, secret)] != "W":
        violations.append({"actor": mod, "reason": "Wrong role assignment", "turn": 2})
    return ClassicAudit(roles, key), violations


def gameplay(state):
    """Omit settlement metadata and fields changed by closing the table."""
    ignored = {"history", "result", "challenges", "phase", "deadline", "due", "turn"}
    return {k: v for k, v in asdict(state).items() if k not in ignored}


def verify(game, secret):
    rules, violations = open_deal(game, secret)
    roles = rules.roles
    mod = game.moderator
    invalid_hunt = False
    orders = {}
    replay = replay_start(game)
    for position, event in enumerate(ordered_events(replay, game.history)):
        actor, action, value = event["actor"], event["action"], event["value"]
        if action == "timeout":
            replay.expire(event["time"])
            continue
        if action == "move" and not rules.order(replay, actor, value):
            invalid_hunt |= roles[actor] == "W" or game.capacity == PACK_SEATS
            violations.append(
                {"actor": actor, "reason": "Invalid night order", "turn": replay.turn}
            )
        if action == "move":
            # Index by transcript position to keep Noops and simultaneous orders distinct.
            orders[str(position)] = rules.last_order
        if action == "check":
            ended = bool(winning_side(replay.alive, roles))
            if ended != (value == "finish"):
                violations.append(
                    {
                        "actor": mod,
                        "reason": "Continued after victory"
                        if ended
                        else "Premature finish",
                        "turn": replay.turn,
                    }
                )
        if action == "kill":
            problem = rules.resolve(replay, value)
            if problem:
                violations.append({"actor": mod, "turn": replay.turn, **problem})
        replay.play(actor, action, value, event["time"])
        require(
            event.get("eliminated")
            == (replay.victim if replay.phase == Phase.CHECK else None),
            "Elimination differs from replay",
        )

    require(
        replay.phase == Phase.AUDIT and gameplay(replay) == gameplay(game),
        "State differs from replay",
    )
    winner = winning_side(replay.alive, roles)
    if not violations and not replay.interruption:
        require(winner, "No verified winner")
    return {
        "orders": orders,
        **verdict(
            game, rules.roles, replay.interruption, winner, violations, invalid_hunt
        ),
    }


def verdict(game, roles, interruption, winner, violations, invalid_hunt):
    """Apply responsibility only to actions that did not depend on a corrupt deal or report."""
    mod = game.moderator
    report = dict(interruption)
    if violations:
        # A corrupt deal makes player orders and missing confirmations unreliable.
        if any(
            v["reason"] in ("Invalid role distribution", "Wrong role assignment")
            for v in violations
        ):
            violations = violations[:1]
        if game.capacity == PACK_SEATS:
            # Keep independent earlier faults, but no orders based on a false report.
            for i, fault in enumerate(violations):
                if fault["actor"] == mod:
                    violations = violations[: i + 1]
                    break
        offenders = {v["actor"] for v in violations}
        # A villager's malformed Noop cannot change the victim or the ballot.
        # A bad hunt invalidates subsequent duties, but not simultaneous orders.
        if mod not in offenders and (
            not invalid_hunt or report.get("missing") == Phase.NIGHT
        ):
            offenders.update(report.get("penalties", {}))
        elif report.get("penalties"):
            report["waived"] = {
                p: "Invalid moderator action" if mod in offenders else "Invalid hunt"
                for p in report["penalties"]
                if p not in offenders
            }
        report["penalties"] = {
            actor: game.locked(actor) for actor in game.keys if actor in offenders
        }
    return {
        **report,
        "status": "invalid" if violations else report.get("status", "verified"),
        "roles": roles,
        "violations": violations,
        "winner": "" if violations or report else winner,
    }


def verify_timeout(game):
    """Establish responsibility from the public transcript without secret keys."""
    replay = replay_start(game)
    for event in ordered_events(replay, game.history[:-1]):
        if event["action"] == "timeout":
            replay.expire(event["time"])
        else:
            replay.play(event["actor"], event["action"], event["value"], event["time"])
    last = game.history[-1]
    require(
        last["action"] == "timeout"
        and last["turn"] == replay.turn
        and last["time"] == game.result["time"]
        and not replay.result
    )
    require(
        replay.moderator == game.moderator
        and replay.keys == game.keys
        and replay.seeds == game.seeds
    )
    return replay.timeout(last["time"])
