"""Safety checks for interrupted matches, public ballots and actual token accounting."""

import random
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from application.backend.registry import Registry
from infrastructure.cartesi.rollups import process
from infrastructure.practice import PracticeRegistry
from infrastructure.tokens.assets import UNIT, config
from tests.backend.scenario import MatchCase, a, b, c, d, mod, wolf
from tests.backend.test_rollups import request


class EvidenceTests(MatchCase):
    def interrupt(self):
        now = self.game.deadline
        self.submit(a, "timeout", now=now)
        self.assertEqual(self.game.phase, "audit")
        self.assertFalse(self.game.result)
        self.assertEqual(self.game.deadline, now + 330)
        self.reject(a, "challenge", now=now)
        self.submit(mod, "audit", self.key(mod), now=now + 329)
        self.send(a, "challenge", now=now + 330)
        return self.game.result

    def test_one_bad_box_never_penalizes_receiver(self):
        self.register("corrupt")
        self.send(mod, "deal", {**self.roles(), a: "00" * 29})
        for player in (wolf, b, c, d):
            self.send(player, "confirm")
        result = self.interrupt()
        self.assertEqual(result["penalties"], {mod: 2500})
        self.assertEqual(result["payouts"][a], 2880)

    def test_well_formed_but_rigged_draw(self):
        self.start("rigged", "VWVVV")
        result = self.interrupt()
        self.assertEqual(result["violations"][0]["reason"], "Wrong role assignment")
        self.assertEqual(result["payouts"][mod], 0)

    def test_wrong_kill_survives_later_timeout(self):
        self.night(a, b)
        self.send(wolf, "vote", c)
        result = self.interrupt()
        self.assertEqual(result["violations"][0]["reason"], "Wrong victim")
        self.assertEqual(result["penalties"], {mod: 2500})

    def test_bad_order_forfeits_stake(self):
        self.orders(a, {b: "1"})
        self.send(mod, "kill", a)
        self.send(a, "reveal", self.key(a))
        self.vote(wolf)
        result = self.audit()
        self.assertEqual(result["payouts"][b], 0)
        self.assertEqual(result["payouts"][mod], 2880)

    def test_bad_sleeps_and_missing_moderator_announcement(self):
        self.orders(a, {b: "1", c: "2"})
        result = self.interrupt()
        self.assertEqual(result["penalties"], {mod: 2500, b: 2500, c: 2500})
        self.assertEqual(sum(result["payouts"].values()), 15000)

    def test_missing_interrupted_audit_slashes_bond(self):
        self.submit(a, "timeout", now=self.game.deadline)
        self.submit(b, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["payouts"][mod], 0)
        self.send(c, "challenge", now=self.game.result["time"])

    def test_public_vote_is_immediate_and_final(self):
        self.night(a)
        turn = self.game.turn
        deadline = self.game.deadline
        self.reject(mod, "vote", wolf)
        self.reject(a, "vote", wolf)
        self.reject(b, "vote", a)
        self.reject(b, "commit", "01" * 32)
        self.reject(b, "vote", {"target": wolf, "salt": "01" * 32})
        self.send(b, "vote", wolf)
        view = self.state.inspect(self.room)
        self.assertEqual(view["votes"], {b: wolf})
        self.assertEqual(view["history"][-1]["value"], wolf)
        self.assertEqual(view["history"][-1]["actor"], b)
        self.assertNotIn(b, view["pending"])
        self.assertEqual((view["turn"], view["deadline"]), (turn, deadline))
        self.reject(b, "vote", c)
        self.reject(b, "vote", wolf)
        for actor in [wolf, c, d]:
            self.send(actor, "vote", wolf)
        self.assertEqual(self.game.phase, "reveal")
        self.assertEqual(self.game.victim, wolf)
        self.assertEqual(self.game.turn, turn + 1)
        self.assertEqual(
            len([e for e in self.game.history if e["action"] == "vote"]), 4
        )

    def test_missing_public_vote(self):
        self.night(a)
        for actor in [wolf, c, d]:
            self.send(actor, "vote", wolf)
        self.reject(b, "vote", wolf, now=self.game.deadline)
        self.assertEqual(self.interrupt()["penalties"], {b: 2500})

    def test_restart_replays_settlement_and_rejections(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "game.db"
            self.state = PracticeRegistry(path)
            self.start("recover")
            self.night(a)
            self.vote(wolf)
            self.audit()
            self.send(a, "challenge")
            settle = self.command("settle")
            self.state.advance(c, settle, 10)
            with self.assertRaises(ValueError):
                self.state.advance(c, settle, 10)
            self.assertNotIn(self.room, self.state.games)
            self.assertEqual(self.state.inspect()["games"], [])
            self.assertEqual(
                self.state.db.execute("SELECT count(*) FROM inputs").fetchone()[0], 0
            )
            self.state.db.close()
            restored = PracticeRegistry(path)
            self.assertEqual(restored.inspect(self.room), self.state.inspect(self.room))
            self.assertEqual(restored.balances, self.state.balances)
            restored.db.close()


class CustodyTests(unittest.TestCase):
    def setUp(self):
        self.settings = config()
        self.state = Registry(self.settings)
        self.portal = self.settings["portal"]
        self.token = self.settings["token"]

    def deposit(self, actor, amount, index=1, sender=None, token=None):
        data = request(sender or self.portal, {}, index)
        data["data"]["payload"] = (token or self.token) + actor[2:] + f"{amount:064x}"
        return process(self.state, data)

    def withdraw(self, actor, amount, nonce=0, **extra):
        cmd = dict(
            action="withdraw", version=1, amount=str(amount), nonce=nonce, **extra
        )
        return process(self.state, request(actor, cmd, 100 + nonce))

    def test_deposit_authenticity_and_duplicates(self):
        for kwargs in [{"token": b}, {"sender": c}]:
            with self.assertRaises(ValueError):
                self.deposit(a, UNIT, **kwargs)
        self.deposit(a, UNIT)
        with self.assertRaises(ValueError):
            self.deposit(a, UNIT)
        self.assertEqual(self.state.balances, {a: 1})

    def test_zero_initial_balance_and_decimal_precision(self):
        self.assertEqual(self.state.inspect()["initial"], 0)
        self.deposit(a, UNIT - 1)
        self.deposit(a, 2, 2)
        self.assertEqual(self.state.balances[a], 1)
        self.assertEqual(self.state.assets.dust[a], 1)
        kind, voucher = self.withdraw(a, UNIT + 1)
        self.assertEqual(kind, "voucher")
        self.assertEqual(voucher["destination"], self.token)
        self.assertEqual(voucher["value"], "0x" + "00" * 32)
        self.assertEqual(
            voucher["payload"], "0xa9059cbb" + a[2:].zfill(64) + f"{UNIT + 1:064x}"
        )
        self.assertEqual(self.state.balances[a], 0)
        self.assertEqual(self.state.assets.dust[a], 0)

    def test_no_delegate_or_redirect_or_replay(self):
        self.deposit(a, 100)
        for extra in [{"owner": a}, {"recipient": b}, {"session": c}]:
            with self.assertRaises(ValueError):
                self.withdraw(a, 1, **extra)
        for bad in [0, -1, 101, "1.5", "1e3"]:
            with self.assertRaises(ValueError):
                self.withdraw(a, bad)
        self.withdraw(a, 30)
        with self.assertRaises(ValueError):
            self.withdraw(a, 30)
        self.withdraw(a, 70, 1)

    def test_wrong_chain(self):
        req = request(a, {}, 1)
        req["data"]["metadata"]["chain_id"] = 1
        with self.assertRaises(ValueError):
            process(self.state, req)

    def test_randomized_conservation(self):
        rng = random.Random(123)
        issued = 0
        for index in range(1, 1001):
            actor = rng.choice([a, b, c, d])
            funds = self.state.balances.get(
                actor, 0
            ) * UNIT + self.state.assets.dust.get(actor, 0)
            if funds and rng.randrange(2):
                amount = rng.randint(1, funds)
                self.withdraw(
                    actor, amount, len(self.state.assets.withdrawals.get(actor, []))
                )
                issued -= amount
            else:
                amount = rng.randint(1, 10000 * UNIT)
                self.deposit(actor, amount, index)
                issued += amount
            self.assertEqual(
                sum(self.state.balances.values()) * UNIT
                + sum(self.state.assets.dust.values()),
                issued,
            )


class ProfitTests(MatchCase):
    def setUp(self):
        self.settings = config()
        self.owner = self.settings["operator"]
        self.state = Registry(self.settings)
        self.state.balances = dict.fromkeys(self.players, 12500)
        self.start("revenue")

    def request_profit(self, actor, amount, nonce=0, **fields):
        cmd = {
            "action": "withdraw_profit",
            "version": 1,
            "nonce": nonce,
            "amount": str(amount),
            **fields,
        }
        return process(self.state, request(actor, cmd, 51))

    def finish(self):
        self.night(a)
        self.vote(wolf)
        self.audit()

    def test_only_fixed_host_fee_on_misconduct(self):
        self.night(a, b)
        self.vote(wolf)
        self.audit()
        self.assertEqual(self.state.assets.profit, 600 * UNIT)
        with self.assertRaises(ValueError):
            self.request_profit(self.owner, 600 * UNIT + 1)

    def test_charge_exactly_once_and_only_pay_pinned_wallet(self):
        self.finish()
        before = deepcopy(self.state.balances)
        self.send(a, "challenge")
        self.send(wolf, "challenge")
        self.assertEqual(self.state.assets.profit, 600 * UNIT)
        self.assertEqual(sum(before.values()) + 600, 75000)
        for actor in self.players + ["0x" + "cc" * 20]:
            with self.assertRaises(ValueError):
                self.request_profit(actor, 1)
        for extra in (
            {"owner": self.owner},
            {"recipient": a},
            {"session": b},
            {"operator": c},
        ):
            with self.assertRaises(ValueError):
                self.request_profit(self.owner, 1, **extra)
        kind, voucher = self.request_profit(self.owner, 40 * UNIT)
        self.assertEqual(kind, "voucher")
        self.assertEqual(voucher["payload"][34:74], self.owner[2:])
        self.assertEqual(self.state.assets.profit, 560 * UNIT)
        with self.assertRaises(ValueError):
            self.request_profit(self.owner, 40 * UNIT)
        with self.assertRaises(ValueError):
            self.request_profit(self.owner, 561 * UNIT, 1)
        self.request_profit(self.owner, 560 * UNIT, 1)
        self.assertEqual(self.state.assets.profit, 0)
        self.assertEqual(self.state.balances, before)

    def test_operator_cannot_spend_player_funds_or_locked_stakes(self):
        self.state.balances[self.owner] = 10000
        with self.assertRaises(ValueError):
            self.request_profit(self.owner, 1)
        self.finish()
        self.state.assets.withdraw(
            self.state.balances,
            self.owner,
            {
                "version": 1,
                "action": "withdraw",
                "nonce": 0,
                "amount": str(10000 * UNIT),
            },
            52,
        )
        self.assertEqual(self.state.assets.profit, 600 * UNIT)
        with self.assertRaises(ValueError):
            self.state.assets.withdraw(
                self.state.balances,
                self.owner,
                {"version": 1, "action": "withdraw", "nonce": 1, "amount": "1"},
                53,
            )
        self.request_profit(self.owner, UNIT, 1)
        self.state.assets.rollback(self.state.balances, self.owner)
        self.assertEqual(self.state.assets.profit, 600 * UNIT)
        self.assertEqual(self.state.balances[self.owner], 0)


class CapacityTests(unittest.TestCase):
    def test_thousand_settlements_and_one_hundred_active_rooms(self):
        actor = "0x" + "ab" * 20
        fixture = MatchCase()
        fixture.setUp()
        key = fixture.public_key(a)
        state = Registry()
        for i in range(1100):
            room = f"parallel-{i}"
            cmd = {
                "version": 1,
                "action": "create",
                "game": room,
                "turn": 1,
                "stake": 0,
                "value": {"key": key, "commit": "01" * 32},
            }
            state.advance(actor, cmd, 0, index=i)
        for i in range(1000):
            room = f"parallel-{i}"
            cmd = {"version": 1, "action": "timeout", "game": room, "turn": 1}
            state.advance(actor, cmd, 1800, index=1100 + i)
            state.release(room)
        games = state.inspect()["games"]
        self.assertEqual(len(games), 100)
        self.assertEqual(len(state.settled), 1000)
        self.assertEqual(len(state.inspect("?{}")["games"]), 20)
        self.assertFalse(any(state.settled.values()))
        self.assertEqual(sum(r["phase"] == "lobby" for r in games), 100)
        self.assertFalse(state.balances)
