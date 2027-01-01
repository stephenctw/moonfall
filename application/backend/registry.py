"""Atomic input processing and per-room stake accounting."""

import hashlib
import json
import re
from copy import deepcopy
from dataclasses import asdict, dataclass

from infrastructure.tokens.assets import UNIT, Assets
from infrastructure.validation import require

from .game import Game, Phase
from .queries import accounting, lobby, summary
from .replay import verify, verify_timeout
from .rewards import INITIAL, payouts, validate_stake
from .rules import PACK_SEATS, SESSION_ACTIONS


@dataclass(slots=True)
class Settlement:
    """Keep the digest in binary and allocate challenger storage only on demand."""

    output: int
    digest: bytes
    challenges: tuple[str, ...] = ()

    def view(self):
        return {
            "output": self.output,
            "digest": self.digest.hex(),
            "challenges": list(self.challenges),
        }


class Registry:
    def __init__(self, assets=None):
        self.assets = Assets(assets) if assets else None
        self.initial = 0 if assets else INITIAL
        self.games = {}
        self.balances = {}
        self.sessions = {}
        # Room IDs stay reserved so delayed inputs cannot affect a new match.
        self.settled = {}
        self.statistics = dict.fromkeys(
            ("verified", "pack", "challenges", "challenged", "returns", "fees"), 0
        )

    def initial_moderator(self, actor):
        return ""

    def release(self, room, output=None, replay=None):
        """Drop the room only after practice payment or a successful notice."""
        game = self.games[room]
        require(game.phase == Phase.CLOSED)
        receipt = {}
        if self.assets:
            require(game.result.get("credited") and output is not None)
            receipt = Settlement(output, hashlib.sha256(replay.encode()).digest())
            # Update only after the settlement notice has been accepted. Never
            # retain roles, names or extra per-match data for public statistics.
            paid = game.result["payouts"]
            fees = paid.get("deployer", 0)
            self.statistics["verified"] += game.result["status"] == "verified"
            self.statistics["pack"] += game.capacity == 9
            self.statistics["returns"] += sum(paid.values()) - fees
            self.statistics["fees"] += fees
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
            records = self.assets.outputs[start : start + 50]
            return [{"output": r["output"], "amount": r["amount"]} for r in records]
        if room == "@statistics":
            require(self.assets)
            return {
                **self.statistics,
                "returns": str(self.statistics["returns"]),
                "fees": str(self.statistics["fees"]),
                "settled": len(self.settled),
                "active": len(self.games),
                "vouchers": len(self.assets.outputs),
                "issued": str(self.assets.issued),
                "chain": self.assets.settings["chain"],
                "token": self.assets.settings["token"],
            }
        if room == "@accounting":
            return accounting(self)
        if room:
            if room in self.settled:
                details = self.settled[room].view() if self.assets else {}
                return {"id": room, "settled": True, **details}
            require(room in self.games, "Room not found")
            g = self.games[room]
            return {
                **asdict(g),
                "sessions": dict(self.sessions.get(room, {})),
                "pending": g.pending,
                "at_risk": g.penalties(),
            }
        if self.assets:
            return lobby(self, {})
        return {
            "initial": self.initial,
            "profit": "0",
            "assets": None,
            "withdrawals": {},
            "dust": {},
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
                and hashlib.sha256(replay.encode()).digest() == receipt.digest,
                "Replay does not match settlement",
            )
            g = Game(**json.loads(replay))
            require(g.id == room and g.phase == Phase.CLOSED)
            g.challenges = list(receipt.challenges)
        elif action == "create":
            require(room not in self.games, "Room already exists")
            stake = cmd.get("stake")
            fee = cmd.get("fee", 100 if stake else 0)
            capacity, discussion = cmd.get("capacity", 6), cmd.get("discussion", 0)
            require(
                type(capacity) is int and capacity in (6, PACK_SEATS),
                "Invalid table size or stake",
            )
            roster = cmd.get("roster", [])
            if "roster" in cmd:
                require(
                    isinstance(roster, list)
                    and len(roster) == capacity
                    and roster[0] == actor
                    and all(
                        isinstance(p, str) and re.fullmatch("0x[0-9a-f]{40}", p)
                        for p in roster
                    )
                    and len(set(roster)) == capacity,
                    "Invalid reservation roster",
                )
            validate_stake(stake, fee, capacity)
            require(
                type(discussion) is int and discussion in (0, 15, 30, 60),
                "Unsupported discussion time",
            )
            g = Game(
                room,
                self.initial_moderator(actor),
                stake,
                fee,
                roster=list(roster),
                capacity=capacity,
                discussion=discussion,
            )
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
                    and cmd.get("roster", []) == g.roster
                    and cmd.get("capacity", 6) == g.capacity
                    and cmd.get("discussion", 0) == g.discussion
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
                        **({"eliminated": g.victim} if g.phase == Phase.CHECK else {}),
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
            self.statistics["challenges"] += 1
            self.statistics["challenged"] += len(g.challenges) == 1
            receipt.challenges = tuple(g.challenges)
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
