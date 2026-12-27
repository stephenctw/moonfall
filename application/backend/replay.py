"""Rebuild the public game and check private orders against their original boxes."""

from dataclasses import asdict

from infrastructure.validation import require

from .crypto import decrypt, drawn_wolf, private
from .game import Game, Phase
from .pack import assignment, check_dawn
from .rules import winning_side


def replay_start(game):
    require(game.history, "Missing game history")
    replay = Game(
        game.id, "" if game.draw_commits else game.moderator, game.stake, game.fee
    )
    replay.capacity = game.capacity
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


def verify(game, secret):
    mod = game.moderator
    key = private(secret, game.keys[mod])
    roles = {
        p: decrypt(key, game.keys[p], f"{game.id}:role:{p}", box)
        for p, box in game.roles.items()
    }
    violations = []
    expected = None
    invalid_hunt = False
    orders = {}
    if game.capacity == 9:
        if roles != assignment(game, secret):
            violations.append(
                {"actor": mod, "reason": "Wrong role assignment", "turn": 3}
            )
    elif sorted(roles.values()) != ["V"] * 4 + ["W"]:
        violations.append(
            {"actor": mod, "reason": "Invalid role distribution", "turn": 1}
        )
    elif roles[drawn_wolf(game, secret)] != "W":
        violations.append({"actor": mod, "reason": "Wrong role assignment", "turn": 2})
    replay = replay_start(game)
    for event in ordered_events(replay, game.history):
        actor, action, value = event["actor"], event["action"], event["value"]
        if action == "timeout":
            replay.expire(event["time"])
            continue
        if action == "move":
            target = decrypt(
                key, replay.keys[actor], f"{game.id}:move:{replay.round}:{actor}", value
            )
            if game.capacity == 9 and roles[actor] != "V":
                chosen = (
                    replay.seats[int(target)] if target in list("01234567") else None
                )
                valid_order = chosen in replay.alive and chosen != actor
                if valid_order:
                    orders[actor] = chosen
                else:
                    invalid_hunt = True
            elif roles[actor] == "W":
                target = replay.seats[int(target)] if target in list("01234") else None
                if target in replay.alive and target != actor:
                    expected = target
                    valid_order = True
                else:
                    valid_order = False
                    invalid_hunt = True
            else:
                valid_order = target == "-"
            if not valid_order:
                violations.append(
                    {
                        "actor": actor,
                        "reason": "Invalid night order",
                        "turn": replay.turn,
                    }
                )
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
            if game.capacity == 9:
                problem = check_dawn(replay, roles, orders, value, key)
                if problem and not invalid_hunt:
                    violations.append(
                        {"actor": mod, "reason": problem, "turn": replay.turn}
                    )
                orders = {}
            if expected and expected != value:
                violations.append(
                    {
                        "actor": mod,
                        "reason": "Wrong victim",
                        "turn": replay.turn,
                        "expected": expected,
                        "actual": value,
                    }
                )
            expected = None
        replay.play(actor, action, value, event["time"])
        require(
            event.get("eliminated")
            == (replay.victim if replay.phase == Phase.CHECK else None),
            "Elimination differs from replay",
        )

    # Challenges arrive after closing. Compare only the state produced by gameplay.
    def gameplay(state):
        return {
            k: v
            for k, v in asdict(state).items()
            if k
            not in (
                "history",
                "result",
                "challenges",
                "phase",
                "deadline",
                "due",
                "turn",
            )
        }

    require(
        replay.phase == Phase.AUDIT and gameplay(replay) == gameplay(game),
        "State differs from replay",
    )
    winner = winning_side(replay.alive, roles)
    if not violations and not replay.interruption:
        require(winner, "No verified winner")
    report = dict(replay.interruption)
    if violations:
        # A corrupt deal makes player orders and missing confirmations unreliable.
        if any(
            v["reason"] in ("Invalid role distribution", "Wrong role assignment")
            for v in violations
        ):
            violations = violations[:1]
        offenders = {v["actor"] for v in violations}
        # A villager's malformed sleep cannot change the victim or the ballot.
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
