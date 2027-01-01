"""Cross-component tests with real guest serialization and temporary SQLite."""

import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from infrastructure.cartesi import rollups
from infrastructure.practice import PracticeRegistry
from infrastructure.tokens.assets import UNIT, config
from tests.backend.test_rollups import request
from tests.backend.transcript import completed


def inspect(query):
    return {
        "request_type": "inspect_state",
        "data": {"payload": "0x" + query.encode().hex()},
    }


def deposit(who, amount, index):
    settings = config()
    req = request(settings["portal"], {}, index)
    req["data"]["payload"] = settings["token"] + who[2:] + f"{amount:064x}"
    return req


def withdrawal(amount, profit=False):
    return {
        "version": 1,
        "action": "withdraw_profit" if profit else "withdraw",
        "amount": str(amount),
        "nonce": 0,
    }


class EndOfStream(Exception):
    pass


class Guest:
    """Stand in for the Cartesi HTTP server, including its output numbering."""

    def __init__(self, inputs, reject=()):
        self.inputs = iter(inputs)
        self.statuses = []
        self.outputs = []
        self.reports = []
        self.reject = iter(reject)

    def respond(self, req):
        data = json.loads(req.data)
        path = req.full_url.split("/")[-1]
        if path == "finish":
            self.statuses.append(data["status"])
            message = next(self.inputs, None)
            if message is None:
                raise EndOfStream()
            if callable(message):
                message = message(self.outputs)
            return io.BytesIO(json.dumps(message).encode())
        if path == "voucher":
            if code := next(self.reject, None):
                raise HTTPError(req.full_url, code, "voucher failed", {}, None)
            self.outputs.append(data)
        else:
            decoded = json.loads(bytes.fromhex(data["payload"][2:]))
            if path == "report":
                self.reports.append(decoded)
                return io.BytesIO()
            if path != "notice":
                raise AssertionError(path)
            self.outputs.append(decoded)
        return io.BytesIO(json.dumps({"index": len(self.outputs) - 1}).encode())

    def run(self):
        with (
            patch.dict("os.environ", ROLLUP_HTTP_SERVER_URL="http://guest.test"),
            patch.object(rollups, "urlopen", self.respond),
        ):
            try:
                rollups.main()
            except EndOfStream:
                return self


class GuestLifecycle(unittest.TestCase):
    accounts = tuple(f"0x{i:040x}" for i in range(101, 107))

    def test_two_wins_one_loss_withdraw_only_net_winnings(self):
        wolf, player = self.accounts[1:3]
        query = "?" + json.dumps({"who": player, "wallets": [wolf]})
        # The wolf loses 2,100 twice and still needs a third stake.
        messages = [
            deposit(who, (7500 if i == 1 else 5000) * UNIT, i)
            for i, who in enumerate(self.accounts)
        ]
        for room in ("first", "second", "third"):
            game = completed(room, self.accounts, wolf_win=room == "third")
            for actor, cmd in game.commands:
                messages.append(request(actor, cmd, len(messages)))
            messages.append(inspect(query))

        for _ in range(2):
            messages.append(request(player, withdrawal(300 * UNIT), len(messages)))
        for amount in (3600 * UNIT + 1, 3600 * UNIT):
            messages.append(request(wolf, withdrawal(amount), len(messages)))
        messages.extend([inspect(query), inspect("@outputs/0"), inspect("@accounting")])
        guest = Guest(messages).run()
        first, second, third, replay, overdraw, paid, vouchers, totals = guest.reports
        self.assertEqual(
            [state["balances"][player] for state in (first, second, third, paid)],
            [5300, 5600, 5300, 5000],
        )
        self.assertEqual(
            [state["balances"][wolf] for state in (first, second, third, paid)],
            [5400, 3300, 3600, 0],
        )
        self.assertEqual(guest.statuses.count("reject"), 2)
        self.assertEqual(replay, {"error": "Invalid game input"})
        self.assertEqual(overdraw, replay)
        self.assertEqual(paid["nonce"], 1)
        for row, who, amount in zip(vouchers, [player, wolf], [300, 3600], strict=True):
            voucher = guest.outputs[row["output"]]
            self.assertEqual(voucher["destination"], config()["token"])
            self.assertEqual(
                voucher["payload"], "0xa9059cbb" + who[2:].zfill(64) + f"{amount * UNIT:064x}"
            )
        self.assertEqual(totals["issued"], str(3900 * UNIT))
        self.assertEqual(totals["profit"], str(1800 * UNIT))
        self.assertEqual(totals["locked"], "0")
        self.assertEqual(totals["difference"], "0")

    def test_player_and_operator_vouchers_with_a_live_second_room(self):
        first = completed("one", self.accounts)
        second = completed("two", self.accounts)
        player = self.accounts[2]
        operator = config()["operator"]

        def challenge(outputs):
            notice = next(o for o in outputs if o.get("replay"))
            return request(
                player, dict(first.command("challenge"), replay=notice["replay"]), 100
            )

        messages = [deposit(who, 5000 * UNIT, i) for i, who in enumerate(self.accounts)]
        for left, right in zip(first.commands[:18], second.commands[:18], strict=True):
            for actor, cmd in [left, right]:
                messages.append(request(actor, cmd, len(messages)))
        messages.append(inspect("@accounting"))
        for actor, cmd in first.commands[18:]:
            messages.append(request(actor, cmd, len(messages)))
        messages.extend(
            [
                challenge,
                challenge,
                inspect("one"),
                inspect("two"),
                request(player, withdrawal(400 * UNIT), 101),
                request(operator, withdrawal(600 * UNIT, True), 102),
                inspect("@outputs/0"),
                inspect("@accounting"),
            ]
        )
        guest = Guest(messages).run()
        self.assertEqual(guest.statuses.count("reject"), 1)
        before, error, receipt, live, vouchers, after = guest.reports
        self.assertEqual(before["locked"], str(30000 * UNIT))
        self.assertEqual(error, {"error": "Invalid game input"})
        self.assertEqual(receipt["challenges"], [player])
        self.assertTrue(receipt["settled"])
        self.assertEqual(guest.outputs[receipt["output"]]["game"], "one")
        self.assertEqual(live["phase"], "night")
        self.assertEqual(live["challenges"], [])
        self.assertEqual(len(vouchers), 2)
        for row, who, amount in zip(
            vouchers, [player, operator], [400, 600], strict=True
        ):
            voucher = guest.outputs[row["output"]]
            self.assertEqual(voucher["destination"], config()["token"])
            self.assertEqual(
                voucher["payload"],
                "0xa9059cbb" + who[2:].zfill(64) + f"{amount * UNIT:064x}",
            )
            self.assertEqual(row["amount"], str(amount * UNIT))
        self.assertEqual(after["locked"], str(15000 * UNIT))
        self.assertEqual(after["available"], str(14000 * UNIT))
        self.assertEqual(after["profit"], "0")
        self.assertEqual(after["issued"], str(1000 * UNIT))
        self.assertEqual(after["difference"], "0")

    def test_rejected_voucher_restores_fractional_balance_and_allows_retry_once(self):
        player = self.accounts[0]
        amount = UNIT + 17
        who = "?" + json.dumps({"who": player})
        guest = Guest(
            [
                deposit(player, amount, 0),
                request(player, withdrawal(amount), 1),
                inspect(who),
                inspect("@outputs/0"),
                inspect("@accounting"),
                request(player, withdrawal(amount), 2),
                request(player, withdrawal(amount), 3),
                inspect(who),
                inspect("@accounting"),
            ],
            reject=[400],
        ).run()
        self.assertEqual(guest.statuses[2], "reject")
        self.assertEqual(guest.statuses.count("reject"), 2)
        restored, outputs, before, error, paid, after = guest.reports
        self.assertEqual(outputs, [])
        self.assertEqual(restored["nonce"], 0)
        self.assertEqual(restored["balances"][player], 1)
        self.assertEqual(restored["dust"][player], "17")
        self.assertEqual(before["issued"], "0")
        self.assertEqual(error, {"error": "Invalid game input"})
        self.assertEqual(paid["nonce"], 1)
        self.assertEqual(paid["withdrawals"][player][0]["output"], 1)
        self.assertEqual(after["issued"], str(amount))
        self.assertEqual(after["difference"], "0")

    def test_ambiguous_server_failure_stops_dispatch_without_acknowledging(self):
        player = self.accounts[0]
        guest = Guest(
            [
                deposit(player, UNIT, 0),
                request(player, withdrawal(1), 1),
                inspect("@accounting"),
            ],
            reject=[503],
        )
        with self.assertRaises(HTTPError):
            guest.run()
        self.assertEqual(guest.statuses, ["accept", "accept"])
        self.assertEqual(guest.reports, [])


class PracticeLifecycle(unittest.TestCase):
    def test_restart_after_each_command_and_rejection(self):
        match = completed("recovery")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "journal.db"
            registry = PracticeRegistry(path)
            try:
                for i, (actor, cmd) in enumerate(match.commands):
                    with self.subTest(index=i, action=cmd["action"]):
                        registry.advance(actor, cmd, 10 + i)
                        before = registry.inspect("recovery")
                        balances = dict(registry.balances)
                        with self.assertRaises(ValueError):
                            registry.advance(actor, cmd, 10 + i)
                        registry.db.close()
                        registry = PracticeRegistry(path)
                        self.assertEqual(registry.inspect("recovery"), before)
                        self.assertEqual(registry.balances, balances)
                        self.assertEqual(
                            registry.db.execute(
                                "select count(*) from inputs"
                            ).fetchone()[0],
                            i + 1,
                        )
                registry.advance(actor, {"action": "settle", "game": "recovery"}, 100)
                balances = dict(registry.balances)
                registry.db.close()
                registry = PracticeRegistry(path)
                self.assertEqual(registry.balances, balances)
                self.assertEqual(
                    registry.db.execute("select count(*) from inputs").fetchone()[0], 0
                )
                with self.assertRaises(ValueError):
                    registry.settle("recovery")
            finally:
                registry.db.close()
