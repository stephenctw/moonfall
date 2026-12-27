"""Enumerate the Pack board independently of its encrypted envelope format."""

import unittest
from itertools import combinations, product

from application.backend.game import Game
from application.backend.pack import PackAudit
from application.backend.rules import NOOP, PACK_SEATS, Stage, winning_side


class PackMatrix(unittest.TestCase):
    def setUp(self):
        self.players = list("abcdefgh")
        self.roles = dict(zip(self.players, "WWSCHVVV", strict=True))
        self.game = Game("matrix", "mod", 0, capacity=PACK_SEATS)
        self.game.keys = dict.fromkeys(self.players)
        self.game.alive = self.players.copy()

    def code(self, target):
        return str(self.players.index(target))

    def test_every_surviving_coalition(self):
        for size in range(9):
            for group in combinations(self.players, size):
                alive = set(group)
                expected = ""
                if alive.isdisjoint("ab"):
                    expected = "village"
                elif alive.isdisjoint("cde") or alive.isdisjoint("fgh"):
                    expected = "wolf"
                with self.subTest(group=group):
                    self.assertEqual(winning_side(group, self.roles), expected)

    def test_every_pair_of_targets_in_both_submission_orders(self):
        for first, second in (("a", "b"), ("b", "a")):
            for prey, later in product(self.players, repeat=2):
                with self.subTest(first=first, prey=prey, later=later):
                    audit = PackAudit(self.roles, None)
                    self.assertTrue(audit.apply(self.game, first, self.code(prey)))
                    self.assertTrue(audit.apply(self.game, second, self.code(later)))
                    self.assertEqual(audit.report(self.game, "d"), self.code(prey))
                    self.assertEqual(audit.night.casualties(self.game), [prey])

    def test_every_legal_hunt_potion_and_shot(self):
        g = self.game
        for prey in self.players:
            potions = [None] + [p for p in self.players if p != "d"]
            if prey != "d":
                potions.append("+")
            for potion in potions:
                may_shoot = prey == "e" and potion not in ("+", "e")
                shots = [None] + (
                    [p for p in self.players if p != "e"] if may_shoot else []
                )
                for shot in shots:
                    with self.subTest(prey=prey, potion=potion, shot=shot):
                        audit = PackAudit(self.roles, None)
                        g.stage = Stage.HUNT
                        self.assertTrue(audit.apply(g, "a", self.code(prey)))
                        g.stage = Stage.POTION
                        choice = (
                            self.code(potion)
                            if potion in self.players
                            else potion or NOOP
                        )
                        self.assertTrue(audit.apply(g, "d", choice))
                        for p in self.players:
                            expected = "+" if may_shoot and p == "e" else NOOP
                            self.assertEqual(audit.report(g, p), expected)
                        g.stage = Stage.SHOT
                        self.assertTrue(
                            audit.apply(g, "e", self.code(shot) if shot else NOOP)
                        )
                        deaths = set() if potion == "+" else {prey, potion, shot}
                        fallen = [p for p in self.players if p in deaths]
                        self.assertIsNone(audit.resolve(g, fallen))
                        self.assertEqual(audit.night.casualties(g), [])
                        self.assertEqual(audit.heal, potion != "+")
                        self.assertEqual(audit.poison, potion not in self.players)

    def test_all_inspections_and_private_recipients(self):
        for target in self.players:
            audit = PackAudit(self.roles, None)
            self.assertEqual(
                audit.apply(self.game, "c", self.code(target)), target != "c"
            )
            for p in self.players:
                expected = NOOP
                if p == "c" and target != "c":
                    expected = "W" if target in "ab" else "V"
                self.assertEqual(audit.report(self.game, p), expected)

    def test_noop_and_illegal_payloads_by_stage(self):
        for stage, actor in product(Stage, self.players):
            self.game.stage = stage
            audit = PackAudit(self.roles, None)
            required = stage == Stage.HUNT and actor in "abc"
            self.assertEqual(audit.apply(self.game, actor, NOOP), not required)
            for invalid in ("?", "9", "8", "", "00", " ", "X", "W", "+"):
                self.assertFalse(audit.apply(self.game, actor, invalid))
            if not required and not (stage == Stage.POTION and actor == "d"):
                self.assertFalse(audit.apply(self.game, actor, "7"))

    def test_no_action_can_target_a_fallen_seat(self):
        self.game.alive.remove("h")
        for stage, actor in product(Stage, self.game.alive):
            self.game.stage = stage
            self.game.victim = "e"
            audit = PackAudit(self.roles, None)
            audit.night.prey = "e"
            self.assertFalse(audit.apply(self.game, actor, self.code("h")))

    def test_day_shot_only_for_voted_hunter(self):
        self.game.stage = Stage.BALLOT
        for victim, actor in product(self.players, repeat=2):
            self.game.victim = victim
            audit = PackAudit(self.roles, None)
            allowed = victim == actor == "e"
            self.assertEqual(audit.apply(self.game, actor, "0"), allowed)
            self.assertEqual(
                audit.night.casualties(self.game), ["a", "e"] if allowed else [victim]
            )

    def test_no_second_antidote_or_target_notification(self):
        audit = PackAudit(self.roles, None)
        for used in (False, True):
            self.game.stage = Stage.HUNT
            self.assertTrue(audit.apply(self.game, "b", "5"))
            self.assertEqual(audit.report(self.game, "d"), NOOP if used else "5")
            self.game.stage = Stage.POTION
            self.assertEqual(audit.apply(self.game, "d", "+"), not used)
            self.game.stage = Stage.SHOT
            self.assertIsNone(audit.resolve(self.game, ["f"] if used else []))
