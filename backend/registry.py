"""Atomic input processing and per-room stake accounting."""

import re
from copy import deepcopy
from dataclasses import asdict

from .assets import UNIT, Assets
from .crypto import require
from .game import Game, Phase
from .replay import verify, verify_timeout

SESSION_ACTIONS = {
    "deal",
    "confirm",
    "move",
    "kill",
    "commit",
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
    amounts = {p: stake for p in g.seats}
    mod = g.moderator
    amounts[mod] = 5 * stake
    if g.result["status"] == "verified":
        amounts[mod] += stake * 12 // 100
        amounts["deployer"] = stake * 4 // 100
        for p, role in g.result["roles"].items():
            if g.winner == "wolf":
                amounts[p] = stake * (184 if role == "W" else 75) // 100
            else:
                amounts[p] = stake * (0 if role == "W" else 121) // 100
    elif penalties := g.result.get("penalties"):
        for p, amount in penalties.items():
            amounts[p] -= amount
        recipients = [p for p in g.seats if p not in penalties]
        if not recipients:
            # With no eligible player, return forfeitures to their original
            # owners. Invalid games must never create hosting revenue.
            for p, amount in penalties.items():
                amounts[p] += amount
            return amounts
        share, extra = divmod(sum(penalties.values()), len(recipients))
        for i, p in enumerate(recipients):
            amounts[p] += share + (i < extra)
    require(
        sum(amounts.values()) == stake * (5 + len(g.seats)), "Unbalanced settlement"
    )
    return amounts


class Registry:
    def __init__(self, assets=None):
        self.assets = Assets(assets) if assets else None
        self.initial = 0 if assets else INITIAL
        self.games = {}
        self.balances = {}
        self.sessions = {}

    def inspect(self, room=""):
        if room:
            require(room in self.games, "Room not found")
            g = self.games[room]
            return {
                **asdict(g),
                "sessions": dict(self.sessions.get(room, {})),
                "pending": g.pending,
                "at_risk": g.penalties(preview=True),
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
            "games": [
                {
                    "id": g.id,
                    "phase": g.phase,
                    "deadline": g.deadline,
                    "pending": g.pending,
                    "players": list(g.keys),
                    "stake": g.stake,
                    "status": g.result.get("status"),
                    "challenges": len(g.challenges),
                }
                for g in self.games.values()
            ],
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
        if action == "create":
            require(room not in self.games, "Room already exists")
            stake = cmd.get("stake")
            fee = cmd.get("fee", 100 if stake else 0)
            validate_stake(stake, fee)
            g = Game(room, actor, stake, fee)
            g.transition(Phase.LOBBY, now)
            charge = stake * 5
            action = "join"
        else:
            require(room in self.games, "Room not found")
            g = deepcopy(self.games[room])
            if action == "join":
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
