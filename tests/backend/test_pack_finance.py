"""Paid Pack settlement, accounting and ERC-20 voucher regressions."""

from itertools import combinations

from application.backend.rewards import payouts, validate_stake
from infrastructure.tokens.assets import UNIT, config
from tests.backend.pack_scenario import PaidPackScenario
from tests.backend.test_lifecycle import Guest, deposit, inspect, withdrawal
from tests.backend.test_rollups import request


class PaidPack(PaidPackScenario):
    def test_all_stakes_balance_both_factions(self):
        g = self.game
        for stake in range(2500, 20001, 100):
            g.stake = stake
            validate_stake(stake, stake // 25, 9)
            with self.assertRaises(ValueError):
                validate_stake(stake, stake // 25 + 1, 9)
            for winner in ("wolf", "village"):
                g.result = {"status": "verified", "roles": self.team, "winner": winner}
                returns = payouts(g)
                self.assertEqual(sum(returns.values()), 9 * stake)
                self.assertEqual(returns["deployer"], stake * 36 // 100)
                self.assertEqual(returns[self.mod], stake * 112 // 100)
                for actor in g.seats:
                    if (actor in self.wolves) == (winner == "wolf"):
                        self.assertGreaterEqual(returns[actor], stake * 112 // 100)
                    else:
                        self.assertEqual(returns[actor], 0)

    def test_every_nonempty_offender_subset_with_recipients(self):
        g = self.game
        for count in range(1, 9):
            for offenders in combinations(g.keys, count):
                g.result = {
                    "status": "invalid",
                    "penalties": dict.fromkeys(offenders, self.stake),
                }
                amounts = payouts(g)
                self.assertEqual(sum(amounts.values()), 22500)
                self.assertEqual(amounts["deployer"], 900)
                self.assertTrue(all(amounts[p] == 0 for p in offenders))
                remaining = [amounts[p] for p in g.keys if p not in offenders]
                self.assertLessEqual(max(remaining) - min(remaining), 1)

    def test_village_win_includes_fallen_hunter_and_registration_remainder(self):
        self.hunt(self.wolves[0])
        self.step({}, {})
        self.step({}, fallen=self.wolves[:1])
        self.vote_out(self.h, self.wolves[1])
        amounts = self.audit()["payouts"]
        self.assertEqual(amounts[self.mod], 2800)
        self.assertEqual(amounts["deployer"], 900)
        self.assertGreater(amounts[self.h], 2500)
        self.assertEqual(
            [amounts[p] for p in self.game.seats if p not in self.wolves],
            [3134, 3134, 3133, 3133, 3133, 3133],
        )

    def test_moderator_lie_has_no_moderator_bonus(self):
        self.hunt(self.h, lie=True)
        self.step({}, {self.h: "+"})
        self.step({}, fallen=[self.h])
        result = self.audit()
        self.assertEqual(result["status"], "invalid")
        self.assertEqual(result["payouts"][self.mod], 0)
        for player in self.game.seats:
            self.assertEqual(result["payouts"][player], 2700)

    def test_timeout_in_potion_stage(self):
        self.hunt(self.h)
        for p in self.game.alive:
            if p != self.c:
                self.send(p, "move", self.box(p, "move:potion:1", "-"))
        self.send(self.mod, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["penalties"], {self.c: self.stake})
        self.assertEqual(self.game.result["payouts"][self.c], 0)
        self.assertEqual(self.game.result["payouts"][self.mod], 2700)

    def test_portal_settlement_challenge_and_player_and_host_vouchers(self):
        self.finish_wolf_win()
        winner = self.wolves[0]
        self.assertEqual(self.game.result["payouts"][winner], 9400)
        inputs = [deposit(p, self.stake * UNIT, i) for i, p in enumerate(self.players)]
        for actor, cmd in self.inputs:
            inputs.append(request(actor, cmd, len(inputs)))

        def challenge(outputs):
            replay = next(out["replay"] for out in outputs if "replay" in out)
            return request(winner, self.command("challenge") | {"replay": replay}, 200)

        inputs.extend(
            [
                inspect("@accounting"),
                challenge,
                challenge,
                inspect("@accounting"),
                request(winner, withdrawal(900 * UNIT, True), 201),
                request(self.c, withdrawal(UNIT), 202),
                request(winner, withdrawal(9400 * UNIT), 203),
                request(config()["operator"], withdrawal(900 * UNIT, True), 204),
                inspect("@accounting"),
            ]
        )
        guest = Guest(inputs).run()
        self.assertEqual(guest.statuses.count("reject"), 3)
        accounting = [r for r in guest.reports if "difference" in r]
        before, challenged, after = accounting
        self.assertEqual(before, challenged)
        self.assertEqual(before["profit"], str(900 * UNIT))
        self.assertEqual(before["available"], str(21600 * UNIT))
        self.assertEqual(after["difference"], "0")
        self.assertEqual(after["profit"], "0")
        self.assertEqual(after["issued"], str(10300 * UNIT))
        for voucher, p, amount in zip(
            guest.outputs[-2:], [winner, config()["operator"]], [9400, 900], strict=True
        ):
            self.assertEqual(voucher["destination"], config()["token"])
            self.assertEqual(
                voucher["payload"],
                "0xa9059cbb" + p[2:].zfill(64) + f"{amount * UNIT:064x}",
            )
