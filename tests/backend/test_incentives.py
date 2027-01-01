"""Compare credited returns, before gas, for an honest and a withheld audit."""

import argparse
import unittest
from itertools import combinations

from application.backend.game import Game
from application.backend.rewards import payouts, validate_stake


def compare(size, winner, stake):
    validate_stake(stake, stake // (50 if size == 9 else 25), size)
    players = [f"seat{i}" for i in range(1, size)]
    moderator = "moderator"
    g = Game("comparison", moderator, stake, capacity=size)
    g.keys = dict.fromkeys([moderator, *players])
    g.draw_commits = dict.fromkeys(g.keys)
    deck = "WVVVV" if size == 6 else "WWSCHVVV"
    g.result = {
        "status": "verified",
        "roles": dict(zip(players, deck, strict=True)),
        "winner": winner,
    }
    normal = payouts(g)
    g.result = {"status": "incomplete", "penalties": {moderator: stake}}
    interrupted = payouts(g)
    for seats in range(1, size + 1):
        # Maximum change over every same-size group including the moderator.
        delta = max(
            sum(interrupted[p] - normal[p] for p in [moderator, *group])
            for group in combinations(players, seats - 1)
        )
        yield seats, delta, normal["deployer"]


class Incentives(unittest.TestCase):
    def test_report_matches_equal_stake_policy(self):
        for size in (6, 9):
            for winner in ("wolf", "village"):
                table = list(compare(size, winner, 2500))
                self.assertEqual(table[0][1], -2800 if size == 6 else -2650)
                self.assertEqual(table[-1][1], 0)
                self.assertTrue(all(fee == size * 100 for _, _, fee in table))

    def test_no_proper_group_gains_from_withholding(self):
        for size in (6, 9):
            for stake in range(2500, 20001, 100):
                for side in ("village", "wolf"):
                    rows = list(compare(size, side, stake))
                    self.assertEqual(rows[-1][1], 0)
                    for count, change, _ in rows[:-1]:
                        self.assertLess(change, 0, (size, stake, side, count))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stake", type=int, default=2500)
    args = parser.parse_args()
    print("Maximum change in group returns if the moderator alone forfeits, before gas")
    print("seats  honest winner  host fee  group size and change (including moderator)")
    for capacity in (6, 9):
        for side in ("wolf", "village"):
            rows = list(compare(capacity, side, args.stake))
            print(
                f"{capacity:5}  {side:13}  {rows[0][2]:8}  "
                + "  ".join(f"{n} ({change:+})" for n, change, _ in rows)
            )
