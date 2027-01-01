import json
import unittest
from dataclasses import asdict

from infrastructure.cartesi.verify_match import check
from tests.backend.transcript import completed


class Independent(unittest.TestCase):
    def test_playground(self):
        from tests.backend.playground import simulate

        for mode in ("pack", "village", "dishonest", "timeout"):
            for stake in (0, 2500):
                raw, report = simulate(mode, stake)
                self.assertEqual(check(raw), report)
                self.assertEqual(
                    sum(report["payouts"].values()),
                    stake * (9 if mode == "pack" else 6),
                )

    def test_closed_transcripts(self):
        for honest in [False, True]:
            game = completed("replay", honest=honest).game
            data = asdict(game)
            raw = json.dumps(data).encode()
            self.assertEqual(check(raw)["status"], "verified" if honest else "invalid")
            with self.assertRaises(ValueError):
                check(raw, "other")
            for field, value in [
                ("payouts", {}),
                ("winner", "fake"),
                ("orders", {}),
                ("penalties", {"x": 2}),
            ]:
                changed = dict(data, result={**game.result, field: value})
                with self.assertRaises(ValueError):
                    check(json.dumps(changed).encode())

    def test_paid_pack(self):
        from tests.backend.pack_scenario import PaidPackScenario

        match = PaidPackScenario()
        match.setUp()
        match.finish_wolf_win()
        self.assertEqual(
            check(json.dumps(asdict(match.game)).encode())["winner"], "wolf"
        )

    def test_missing_moderator_audit(self):
        from tests.backend.scenario import MatchCase, a, wolf

        match = MatchCase()
        match.setUp()
        match.night(a)
        match.vote(wolf)
        match.submit(a, "timeout", now=match.game.deadline)
        report = check(json.dumps(asdict(match.game)).encode())
        self.assertEqual(report["payouts"][match.game.moderator], 0)
        self.assertEqual(report["status"], "incomplete")
