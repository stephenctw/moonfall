"""Exercise the same encrypted game at every possible interruption point."""

import itertools
import unittest
from copy import deepcopy

from application.backend.game import Game, Phase
from application.backend.registry import Registry
from application.backend.rewards import payouts
from tests.backend.scenario import MatchCase, a, b, mod, players, wolf
from tests.backend.transcript import completed


class DeadlineMatrix(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.match = completed("clock")

    def prefixes(self):
        state = Registry()
        for index, (actor, command) in enumerate(self.match.commands):
            if index:
                yield index, state, actor, command
            state.advance(actor, command, 10)

    def test_last_second_and_cutoff_for_every_input(self):
        phases = set()
        for index, state, actor, command in self.prefixes():
            g = state.games["clock"]
            phases.add(g.phase)
            with self.subTest(index=index, phase=g.phase, action=command["action"]):
                deadline = g.deadline
                before = deepcopy(vars(state))
                timeout = dict(command, action="timeout", value=None)
                with self.assertRaises(ValueError):
                    state.advance(a, timeout, deadline - 1)
                for now in (deadline, deadline + 1):
                    with self.assertRaises(ValueError):
                        state.advance(actor, command, now)
                self.assertEqual(vars(state), before)
                copy = deepcopy(state)
                copy.advance(actor, command, deadline - 1)
                self.assertNotEqual(copy.games["clock"], g)
        self.assertEqual(phases, set(Phase) - {Phase.CLOSED})

    def test_timeout_then_challenge_after_every_input(self):
        for index, state, actor, command in self.prefixes():
            with self.subTest(index=index, action=command["action"]):
                copy = deepcopy(state)
                g = copy.games["clock"]
                now = g.deadline
                timeout = dict(command, action="timeout", value=None)
                copy.advance(b, timeout, now)
                with self.assertRaises(ValueError):
                    copy.advance(actor, command, now)
                with self.assertRaises(ValueError):
                    copy.advance(b, timeout, now)
                updated = copy.games["clock"]
                if updated.phase == Phase.AUDIT:
                    now = updated.deadline - 1
                    copy.advance(
                        mod,
                        dict(
                            command,
                            action="audit",
                            turn=updated.turn,
                            value=self.match.key(mod),
                        ),
                        now,
                    )
                closed = copy.games["clock"]
                self.assertEqual(closed.phase, Phase.CLOSED)
                self.assertEqual(closed.result["missing"], g.phase)
                self.assertEqual(
                    closed.result["penalties"], dict.fromkeys(g.pending, 2500)
                )
                self.assertEqual(
                    sum(closed.result["payouts"].values()), 2500 * len(g.keys)
                )
                challenge = dict(
                    command, action="challenge", turn=closed.turn, value=None
                )
                challenger = next(iter(g.keys))
                copy.advance(challenger, challenge, now)
                self.assertEqual(copy.games["clock"].result, closed.result)
                with self.assertRaises(ValueError):
                    copy.advance(challenger, challenge, now)

    def test_session_and_manual_submission_race_at_every_delegable_step(self):
        for delegated_first in (True, False):
            state = Registry()
            signers = {p: f"0x{i + 100:040x}" for i, p in enumerate(players)}
            for actor, command in self.match.commands:
                if command["action"] in ("create", "join"):
                    state.advance(actor, dict(command, session=signers[actor]), 10)
                    continue
                with self.subTest(
                    action=command["action"], delegated_first=delegated_first
                ):
                    manual = (actor, command)
                    delegated = (signers[actor], dict(command, owner=actor))
                    first, second = (
                        (delegated, manual) if delegated_first else (manual, delegated)
                    )
                    state.advance(*first, 10)
                    before = deepcopy(vars(state))
                    with self.assertRaises(ValueError):
                        state.advance(*second, 10)
                    self.assertEqual(vars(state), before)
            self.assertEqual(state.games["clock"], self.match.game)
            self.assertFalse(state.sessions)


class EvidenceMatrix(MatchCase):
    def test_all_32_role_distributions_including_four_rigged_deals(self):
        self.stake = 0
        for assignment in itertools.product("WV", repeat=5):
            with self.subTest(assignment=assignment):
                self.register("roles-" + "".join(assignment).lower())
                self.send(mod, "deal", self.roles(assignment))
                now = self.game.deadline
                self.submit(mod, "audit", self.key(mod), now)
                result = self.game.result
                if assignment == tuple("WVVVV"):
                    self.assertEqual(result["status"], "incomplete")
                    self.assertEqual(result["violations"], [])
                else:
                    reason = (
                        "Wrong role assignment"
                        if assignment.count("W") == 1
                        else "Invalid role distribution"
                    )
                    self.assertEqual(
                        [(v["actor"], v["reason"]) for v in result["violations"]],
                        [(mod, reason)],
                    )
                self.submit(wolf, "challenge", now=now)

    def test_every_subset_of_bad_sleep_orders_and_missing_announcement(self):
        origin = deepcopy(self.state)
        for count in range(5):
            for offenders in itertools.combinations(players[2:], count):
                with self.subTest(offenders=offenders):
                    self.state = deepcopy(origin)
                    self.orders(a, dict.fromkeys(offenders, "1"))
                    now = self.game.deadline
                    self.submit(mod, "audit", self.key(mod), now)
                    result = self.game.result
                    self.assertEqual(
                        result["penalties"], dict.fromkeys((mod, *offenders), 2500)
                    )
                    self.assertEqual(result["payouts"]["deployer"], 600)
                    self.assertEqual(result["payouts"][wolf], 14400 // (5 - count))
                    self.submit(a, "challenge", now=now)


class EconomicsMatrix(unittest.TestCase):
    def test_every_supported_stake_and_forfeiture_subset(self):
        for stake in range(2500, 20001, 100):
            game = Game("stake", mod, stake, 100)
            game.keys = dict.fromkeys(players)
            game.draw_commits = dict.fromkeys(players)
            net = stake * 96 // 100
            for mask in range(64):
                guilty = {p: stake for i, p in enumerate(players) if mask & (1 << i)}
                game.result = {"status": "incomplete", "penalties": guilty}
                amounts = payouts(game)
                self.assertEqual(amounts.pop("deployer"), stake * 24 // 100)
                self.assertEqual(sum(amounts.values()), 6 * net)
                if len(guilty) == 6:
                    self.assertEqual(amounts, dict.fromkeys(players, net))
                else:
                    for p in guilty:
                        self.assertEqual(amounts.pop(p), 0)
                    self.assertLessEqual(
                        max(amounts.values()) - min(amounts.values()), 1
                    )
