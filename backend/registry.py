"""Atomic input processing and per-room stake accounting."""

import hashlib
import json
import re
from copy import deepcopy
from dataclasses import asdict
from itertools import chain, islice

from .assets import UNIT, Assets
from .crypto import require
from .game import Game, Phase
from .queries import accounting, lobby, summary
from .replay import verify, verify_timeout

SESSION_ACTIONS = {
    "draw",
    "deal",
    "confirm",
    "move",
    "kill",
    "vote",
    "reveal",
    "audit",
}
INITIAL = 100_000


def validate_stake(stake, fee):
    require(type(stake) is int and type(fee) is int)
    if stake == 0:
        require(fee == 0)
        return
    # The honest moderator earns the smallest bonus, 12% of a seat.
    require(0 < fee and 2500 <= stake <= INITIAL // 5 and stake % 100 == 0)
    require(stake * 12 >= 300 * fee, "Stake cannot cover the fee reserve")


def payouts(g):
    stake = g.stake
    amounts = {p: g.locked(p) for p in g.keys}
    mod = g.moderator
    if len(g.keys) < 6:
        return amounts
    # All percentages use the gross buy-in. Six equal deposits fund 576%
    # in seat returns and 24% in host fees. Keep legacy practice excess intact.
    fee = stake * 4 // 100
    amounts["deployer"] = fee * 6
    for p in g.keys:
        amounts[p] -= fee
    if g.result["status"] == "verified":
        amounts[mod] += stake * 16 // 100
        for p, role in g.result["roles"].items():
            if g.winner == "wolf":
                amounts[p] = stake * (176 if role == "W" else 72) // 100
            else:
                amounts[p] = stake * (0 if role == "W" else 116) // 100
    elif penalties := g.result.get("penalties"):
        recipients = [p for p in g.keys if p not in penalties]
        if recipients:
            pool = 0
            for p, amount in penalties.items():
                require(amount == g.locked(p), "Expected a full forfeiture")
                pool += amounts[p]
                amounts[p] = 0
            share, extra = divmod(pool, len(recipients))
            for i, p in enumerate(recipients):
                amounts[p] += share + (i < extra)
    require(
        sum(amounts.values()) == sum(g.locked(p) for p in g.keys),
        "Unbalanced settlement",
    )
    return amounts


class Registry:
    def __init__(self, assets=None):
        self.assets = Assets(assets) if assets else None
        self.initial = 0 if assets else INITIAL
        self.games = {}
        self.balances = {}
        self.sessions = {}
        # Room IDs stay reserved so delayed inputs cannot affect a new match.
        self.settled = {}

    def initial_moderator(self, actor):
        return ""

    def release(self, room, output=None, replay=None):
        """Drop the room only after practice payment or a successful notice."""
        game = self.games[room]
        require(game.phase == Phase.CLOSED)
        receipt = {}
        if self.assets:
            require(game.result.get("credited") and output is not None)
            receipt = {
                "output": output,
                "digest": hashlib.sha256(replay.encode()).hexdigest(),
                "challenges": [],
            }
        self.settled[room] = receipt
        self.sessions.pop(room, None)
        del self.games[room]

    def inspect(self, room=""):
        require(isinstance(room, str))
        if room.startswith("?"):
            query = json.loads(room[1:])
            require(isinstance(query, dict))
            return lobby(self, query)
        if room.startswith("@outputs/"):
            require(self.assets and room[9:].isdigit() and len(room[9:]) <= 9)
            start = int(room[9:]) * 50
            records = chain.from_iterable(self.assets.withdrawals.values())
            return [
                {"output": r["output"], "amount": r["amount"]}
                for r in islice(records, start, start + 50)
            ]
        if room == "@accounting":
            return accounting(self)
        if room:
            if room in self.settled:
                return {"id": room, "settled": True, **self.settled[room]}
            require(room in self.games, "Room not found")
            g = self.games[room]
            return {
                **asdict(g),
                "sessions": dict(self.sessions.get(room, {})),
                "pending": g.pending,
                "at_risk": g.penalties(),
            }
        return {
            "initial": self.initial,
            "profit": str(self.assets.profit) if self.assets else "0",
            "assets": self.assets.settings if self.assets else None,
            "withdrawals": self.assets.withdrawals if self.assets else {},
            "dust": {p: str(v) for p, v in self.assets.dust.items()}
            if self.assets
            else {},
            "balances": self.balances,
            "games": [summary(g) for g in self.games.values()],
        }

    def advance(self, actor, cmd, now, index=0, block=0):
        require(
            isinstance(cmd, dict)
            and type(cmd.get("version")) is int
            and cmd["version"] == 1
        )
        room, action, value = cmd.get("game"), cmd.get("action"), cmd.get("value")
        require(isinstance(room, str) and re.fullmatch("[a-z0-9-]{1,32}", room))
        require(isinstance(actor, str) and re.fullmatch("0x[0-9a-f]{40}", actor))
        require(isinstance(action, str) and type(cmd.get("turn")) is int)
        if action in ("timeout", "confirm", "challenge"):
            require(value is None)
        # Resolve the InputBox sender before gameplay. Replay and accounting use
        # the owning seat, never the temporary transaction signer.
        sessions = self.sessions.get(room, {})
        if "owner" in cmd:
            owner = cmd["owner"]
            require(
                action in SESSION_ACTIONS
                and isinstance(owner, str)
                and sessions.get(owner) == actor,
                "Unauthorized game session",
            )
            actor = owner
        if "session" in cmd:
            session = cmd["session"]
            require(
                action in ("create", "join")
                and isinstance(session, str)
                and re.fullmatch("0x[0-9a-f]{40}", session)
                and session != actor
                and session != "0x" + "0" * 40
                and session not in sessions.values(),
                "Invalid game session",
            )
        funds = self.balances.get(actor, self.initial)
        charge = 0
        receipt = self.settled.get(room)
        if receipt is not None:
            require(action == "challenge" and self.assets, "Room already settled")
            # Check the exact notice bytes before parsing any game state.
            replay = cmd.get("replay")
            require(
                isinstance(replay, str)
                and hashlib.sha256(replay.encode()).hexdigest() == receipt["digest"],
                "Replay does not match settlement",
            )
            g = Game(**json.loads(replay))
            require(g.id == room and g.phase == Phase.CLOSED)
            g.challenges = list(receipt["challenges"])
        elif action == "create":
            require(room not in self.games, "Room already exists")
            stake = cmd.get("stake")
            fee = cmd.get("fee", 100 if stake else 0)
            validate_stake(stake, fee)
            g = Game(room, self.initial_moderator(actor), stake, fee)
            g.transition(Phase.LOBBY, now)
            charge = stake * (5 if g.moderator else 1)
            action = "join"
        else:
            require(room in self.games, "Room not found")
            g = deepcopy(self.games[room])
            if action == "join":
                require(
                    type(cmd.get("stake")) is int
                    and cmd["stake"] == g.stake
                    and type(cmd.get("fee")) is int
                    and cmd["fee"] == g.fee,
                    "Room stake or fee differs from signed terms",
                )
                charge = g.stake
        require(type(now) is int and now >= 0, "Invalid input time")
        if g.history:
            require(now >= g.history[-1]["time"], "Input time moved backwards")
        # A wallet can revoke even if another player just advanced the turn.
        if action == "revoke":
            require(actor in sessions and value is None)
            del sessions[actor]
            return {
                "game": room,
                "action": action,
                "actor": actor,
                "phase": g.phase,
                "turn": g.turn,
                "result": g.result,
            }
        require(cmd["turn"] == g.turn, "Turn changed, refresh")
        require(charge <= funds, "Insufficient test CTSI")
        if (
            action == "audit"
            and g.phase != Phase.AUDIT
            and g.roles
            and now >= g.deadline
        ):
            # The moderator can supply evidence in one input if the keeper is late.
            require(actor == g.moderator and g.phase != Phase.CLOSED)
            g.expire(now)
            g.history.append(
                {
                    "actor": actor,
                    "action": "timeout",
                    "turn": cmd["turn"],
                    "value": None,
                    "time": now,
                    "index": index,
                }
            )
        if action == "challenge":
            require(
                (actor in g.seats or (actor == g.moderator and "timeout" in g.result))
                and actor not in g.challenges
                and ("evidence" in g.result or "timeout" in g.result)
            )
            if "evidence" not in g.result:
                report = verify_timeout(g)
            else:
                report = verify(g, g.result["evidence"])
            require(g.result["payouts"] == payouts(g), "Payout mismatch")
            require(all(g.result[k] == v for k, v in report.items()), "Replay mismatch")
            g.challenges.append(actor)
        elif action == "timeout":
            g.expire(now)
            g.history.append(
                {
                    "actor": actor,
                    "action": "timeout",
                    "turn": cmd["turn"],
                    "value": None,
                    "time": now,
                    "index": index,
                }
            )
        else:
            require(now < g.deadline, "Room expired, submit timeout")
            if action == "audit":
                require(g.phase == Phase.AUDIT and actor == g.moderator)
                g.result = verify(g, value)
            else:
                g.play(actor, action, value, now)
                g.history.append(
                    {
                        "actor": actor,
                        "action": action,
                        "turn": cmd["turn"],
                        "value": value,
                        "time": now,
                        "index": index,
                    }
                )
        if g.result and g.phase != Phase.CLOSED:
            g.result.update(index=index, block=block, time=now, payouts=payouts(g))
            g.transition(Phase.CLOSED, now)
            if action == "audit":
                g.result["evidence"] = value
            if self.assets:
                # Provisional in the rollup. Only a finalized proof can move L1 funds.
                for recipient, amount in g.result["payouts"].items():
                    if recipient == "deployer":
                        self.assets.profit += amount * UNIT
                        continue
                    self.balances[recipient] = self.balances.get(recipient, 0) + amount
                g.result["credited"] = True
        if g.phase == Phase.CLOSED:
            self.sessions.pop(room, None)
        elif "session" in cmd:
            self.sessions.setdefault(room, {})[actor] = cmd["session"]
        if receipt is not None:
            receipt["challenges"] = g.challenges
        else:
            self.games[room] = g
        if charge:
            self.balances[actor] = funds - charge
        return {
            "game": room,
            "phase": g.phase,
            "turn": g.turn,
            "action": action,
            "actor": actor,
            "result": g.result,
        }
