import json

from application.backend.registry import Registry
from infrastructure.cartesi.rollups import process
from infrastructure.tokens.assets import UNIT, config
from tests.backend.scenario import MatchCase, a, b, c, mod, wolf
from tests.backend.test_rollups import request


class SafetyTests(MatchCase):
    def late_ballot(self, tied):
        # Relative to the start at 10, all blocks are 12 seconds apart.
        for p in self.game.alive:
            self.submit(
                p, "move", self.box(p, "move:1", "1" if p == wolf else "-"), now=154
            )
        self.submit(mod, "kill", a, now=298)
        self.submit(mod, "check", "continue", now=442)
        for p in self.game.alive:
            self.submit(p, "vote", p if tied else b, now=598)

    def test_last_slot_check_can_finish_after_round(self):
        self.late_ballot(False)
        self.assertEqual(self.game.deadline, 748)
        self.submit(mod, "check", "continue", now=622)
        self.assertEqual(self.game.round_deadline, 1222)
        self.assertEqual(self.game.phase, "night")

    def test_exactly_90_seconds_allows_another_revote(self):
        self.night(a)
        for now in [200, 400, 520]:
            for p in self.game.alive:
                self.submit(p, "vote", wolf if p in (wolf, b) else c, now=now)
        self.assertEqual(self.game.revotes, 3)
        self.assertEqual(self.game.deadline, 610)
        for p in self.game.alive:
            self.submit(p, "vote", wolf, now=521)
        self.submit(mod, "check", "finish", now=522)
        self.submit(mod, "audit", self.key(mod), now=523)
        self.assertEqual(self.game.result["winner"], "village")
        self.submit(c, "challenge", now=524)

    def test_short_runoff_draws_among_leaders_with_full_check_time(self):
        self.late_ballot(True)
        self.assertEqual(self.game.phase, "vote")
        self.assertEqual(self.game.deadline, 688)
        left, right, _ = self.game.candidates
        for i, p in enumerate(self.game.alive):
            self.submit(p, "vote", left if i < 2 else right, now=610)
        self.assertEqual(self.game.phase, "check")
        self.assertEqual(self.game.deadline, 760)
        self.assertEqual(self.game.tiebreak["selected"], self.game.victim)
        self.assertEqual(self.game.pending, [mod])
        self.submit(b, "timeout", now=760)
        self.submit(mod, "audit", self.key(mod), now=761)
        self.assertEqual(self.game.result["penalties"], {mod: 2500})
        self.submit(b, "challenge", now=762)

    def test_independent_absence_and_invalid_noop(self):
        self.orders(a, {b: "1"})
        self.send(mod, "kill", a)
        self.check()
        for p in self.game.alive:
            if p != c:
                self.submit(p, "vote", wolf)
        self.send(c, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["penalties"], {b: 2500, c: 2500})
        self.submit(c, "challenge", now=250)

    def test_wrong_kill_explains_waived_absences(self):
        self.night(a, b)
        self.send(a, "timeout", now=self.game.deadline)
        self.assertEqual(set(self.game.result["waived"]), set(self.game.alive))
        self.assertEqual(self.game.result["penalties"], {mod: 2500})

    def test_large_portal_metadata_credits_once(self):
        cfg = config()
        state = Registry(cfg)
        prefix = bytes.fromhex(cfg["token"][2:] + a[2:]) + UNIT.to_bytes(32, "big")
        for i, size in enumerate((72, 4096, 4097, 64000)):
            req = request(cfg["portal"], {}, i)
            req["data"]["payload"] = "0x" + (prefix + bytes(size - 72)).hex()
            process(state, req)
            with self.assertRaises(ValueError):
                process(state, req)
            self.assertEqual(state.balances[a], i + 1)
        self.assertEqual(state.inspect("@accounting")["difference"], "0")

    def test_chain_inspection_bounds_default_page_and_wallet_data(self):
        for i in range(22):
            self.stake = 0
            self.register(f"public-{i}", 1)
        state = Registry(config())
        state.games.update(self.state.games)
        state.balances[a] = 100
        view = state.inspect()
        self.assertEqual(len(view["games"]), 20)
        self.assertEqual(view["balances"], {})
        self.assertEqual(view["total"], len(state.games))

    def test_bounded_table_balance_view(self):
        state = Registry(config())
        wallets = [f"0x{i:040x}" for i in range(9)]
        state.balances[wallets[0]] = 123
        state.assets.dust[wallets[0]] = UNIT // 2
        state.balances[a] = 600

        def query(group):
            return state.inspect("?" + json.dumps({"wallets": group}))

        self.assertEqual(
            query(wallets)["balances"], {p: state.balances.get(p, 0) for p in wallets}
        )
        self.assertEqual(query(wallets)["dust"][wallets[0]], str(UNIT // 2))
        for invalid in (wallets + [a], "bad", [None], ["deployer"], ["0x1"]):
            with self.assertRaises(ValueError):
                query(invalid)

    def test_voucher_pages_follow_issuance_across_owners_and_rollback(self):
        state = Registry(config())
        state.balances.update({a: 100, b: 100})
        for i in range(51):
            owner = (a, b)[i % 2]
            state.assets.withdraw(
                state.balances,
                owner,
                {"version": 1, "action": "withdraw", "amount": "1", "nonce": i // 2},
                i,
            )
            state.assets.withdrawals[owner][-1]["output"] = i * 3
        page = state.inspect("@outputs/0")
        self.assertEqual([r["output"] for r in page], list(range(0, 150, 3)))
        self.assertEqual(state.inspect("@outputs/1"), [{"output": 150, "amount": "1"}])
        state.assets.rollback(state.balances, a)
        self.assertEqual(state.inspect("@outputs/1"), [])
        self.assertEqual(state.inspect("@outputs/0"), page)
        self.assertEqual(state.assets.issued, 50)
