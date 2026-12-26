"""End-to-end moderation, encrypted evidence, and replay disputes."""

from copy import deepcopy
from itertools import permutations

from application.backend.registry import Registry
from application.backend.rules import winning_side
from tests.backend.scenario import MatchCase, a, b, c, d, mod, wolf

outsider = "0x" + "f" * 40


class ModerationTest(MatchCase):
    def assert_slashed(self, reason):
        report = self.audit()
        self.assertEqual(report["status"], "invalid")
        self.assertEqual(report["winner"], "")
        self.assertIn(
            (mod, reason), [(v["actor"], v["reason"]) for v in report["violations"]]
        )
        self.assertEqual(
            report["payouts"],
            {mod: 0, "deployer": 600, **{p: 2880 for p in self.game.seats}},
        )
        self.send(a, "challenge")
        self.assertEqual(self.game.challenges, [a])
        self.assertEqual(self.game.result, report)

    def test_victory_counts_all_surviving_wolves(self):
        roles = {wolf: "W", a: "W", b: "V", c: "V", d: "V"}
        self.assertEqual(winning_side([wolf, a, b, c, d], roles), "")
        self.assertEqual(winning_side([a, b, c], roles), "")
        self.assertEqual(winning_side([wolf, a, b, c], roles), "wolf")
        self.assertEqual(winning_side([b, c], roles), "village")

    def test_fallen_seats_never_publish_a_key(self):
        self.orders(a)
        self.send(mod, "kill", a)
        self.assertEqual(self.game.pending, [mod])
        self.reject(a, "reveal", self.key(a))
        self.reject(a, "check", "continue")
        self.reject(mod, "check", self.key(a))
        self.check()
        self.vote(b)
        self.night(c)
        view = self.state.inspect(self.room)
        self.assertNotIn("revealed", view)
        self.assertEqual(view["phase"], "audit")
        self.assertEqual(view["result"], {})
        self.assertEqual(
            [e["value"] for e in view["history"] if e["action"] == "check"],
            ["continue", "continue", "finish"],
        )
        self.assertFalse(any(e["action"] == "reveal" for e in view["history"]))
        self.assertEqual(self.audit()["roles"], dict(zip(self.players[1:], "WVVVV")))

    def test_premature_finish_is_moderator_fault(self):
        self.orders(a)
        self.send(mod, "kill", a)
        self.send(mod, "check", "finish")
        self.assert_slashed("Premature finish")

    def test_play_after_village_win_waives_spurious_timeouts(self):
        self.night(a)
        for p in self.game.alive:
            self.send(p, "vote", wolf)
        self.send(mod, "check", "continue")
        self.submit(b, "timeout", now=self.game.deadline)
        self.submit(mod, "audit", self.key(mod), now=self.game.deadline - 1)
        self.assertEqual(self.game.result["penalties"], {mod: 2500})
        self.assertEqual(
            self.game.result["violations"][0]["reason"], "Continued after victory"
        )
        self.send(a, "challenge", now=self.game.result["time"])

    def test_all_dishonest_first_night_substitutions(self):
        for expected, actual in permutations([a, b, c, d], 2):
            with self.subTest(expected=expected, actual=actual):
                self.state = Registry()
                self.start("pair-" + expected[-1] + actual[-1])
                self.night(expected, actual)
                self.vote(wolf)
                self.assert_slashed("Wrong victim")
                (violation,) = self.game.result["violations"]
                self.assertEqual(
                    (violation["expected"], violation["actual"]), (expected, actual)
                )

    def test_moderator_kills_wolf_instead_of_villager(self):
        self.night(a, wolf)
        self.assertEqual(self.game.phase, "audit")
        self.assert_slashed("Wrong victim")

    def test_second_night_lie_after_honest_first_night(self):
        self.night(a)
        self.vote(b)
        self.night(c, d)
        self.assert_slashed("Wrong victim")
        (violation,) = self.game.result["violations"]
        self.assertEqual(
            violation["turn"],
            [e["turn"] for e in self.game.history if e["action"] == "kill"][-1],
        )

    def test_two_lies_are_both_reported_but_bond_is_slashed_once(self):
        self.night(a, b)
        self.vote(c)
        self.night(a, d)
        self.assert_slashed("Wrong victim")
        self.assertEqual([v["actual"] for v in self.game.result["violations"]], [b, d])

    def test_missing_multiple_and_invalid_roles(self):
        for i, roles in enumerate(["VVVVV", "WWVVV", "WWWWW", "WVVV?"]):
            with self.subTest(roles=roles):
                self.start(f"roles-{i}", roles)
                self.night(a)
                if self.game.phase == "vote":
                    self.vote(wolf)
                if self.game.phase == "night":
                    self.night(b)
                self.assert_slashed("Invalid role distribution")

    def test_swapped_role_boxes_are_not_interchangeable(self):
        self.register("swapped")
        boxes = self.roles()
        boxes[wolf], boxes[a] = boxes[a], boxes[wolf]
        self.send(mod, "deal", boxes)
        for p in self.game.seats:
            self.send(p, "confirm")
        self.night(a)
        self.vote(wolf)
        self.assert_slashed("Invalid role distribution")

    def test_moderator_cannot_end_game_or_publish_wrong_audit_key(self):
        self.reject(mod, "audit", self.key(mod))
        self.night(a)
        self.vote(wolf)
        self.reject(b, "audit", self.key(mod))
        for key in [self.key(a), "00" * 32, "ff" * 32, "abc", None]:
            self.reject(mod, "audit", key)
        self.assertEqual(self.audit()["status"], "verified")

    def test_invalid_order_does_not_accuse_honest_moderator(self):
        for i, (actor, order) in enumerate(
            [(b, "1"), (wolf, "0"), (wolf, "-"), (wolf, "9")]
        ):
            with self.subTest(actor=actor, order=order):
                self.start(f"order-{i}")
                self.orders(a, {actor: order})
                self.send(mod, "kill", a)
                self.check()
                self.vote(wolf)
                result = self.audit()
                self.assertEqual(result["status"], "invalid")
                self.assertEqual(result["payouts"][mod], 2880)
                self.assertEqual(result["payouts"]["deployer"], 600)
                (violation,) = result["violations"]
                self.assertEqual(violation["actor"], actor)
                self.send(actor, "challenge")

    def test_first_night_box_cannot_be_reused_in_round_two(self):
        self.night(a)
        old = self.game.moves[wolf]
        self.vote(b)
        for p in self.game.alive:
            self.send(p, "move", old if p == wolf else self.box(p, "move:2", "-"))
        self.send(mod, "kill", c)
        self.check()
        (violation,) = self.audit()["violations"]
        self.assertEqual(violation["actor"], wolf)
        self.assertEqual(violation["reason"], "Invalid night order")

    def test_wolf_cannot_target_dead_villager(self):
        self.night(a)
        self.vote(b)
        self.night(a, c)
        (violation,) = self.audit()["violations"]
        self.assertEqual(violation["actor"], wolf)


class ChallengeTest(MatchCase):
    def finish(self):
        self.night(a)
        self.vote(wolf)
        return self.audit()

    def test_every_player_may_challenge_once_even_after_elimination(self):
        self.reject(wolf, "challenge")
        report = deepcopy(self.finish())
        balances = self.state.balances.copy()
        history = deepcopy(self.game.history)
        self.reject(mod, "challenge")
        self.reject(outsider, "challenge")
        self.reject(b, "challenge", "override")
        self.reject(b, "challenge", turn=self.game.turn - 1)
        for player in self.game.seats:
            notice = self.send(player, "challenge", now=9999)
            self.assertEqual(notice["action"], "challenge")
            self.assertEqual(notice["result"], report)
            self.reject(player, "challenge", now=10000)
        self.assertEqual(self.game.challenges, self.game.seats)
        self.assertEqual(self.game.history, history)
        self.assertEqual(self.state.balances, balances)

    def test_challenge_detects_forged_result_or_balanced_payout_swap(self):
        self.finish()
        original = deepcopy(self.game.result)
        for field, value in [
            ("status", "invalid"),
            ("winner", "wolf"),
            ("roles", {}),
            ("evidence", self.key(a)),
        ]:
            with self.subTest(field=field):
                self.game.result[field] = value
                self.reject(a, "challenge")
                self.game.result = deepcopy(original)
        payments = self.game.result["payouts"]
        payments[wolf], payments[b] = payments[b], payments[wolf]
        self.reject(c, "challenge")
        self.game.result = original
        self.send(c, "challenge")

    def test_challenge_rejects_missing_duplicate_and_late_events(self):
        self.finish()
        events = deepcopy(self.game.history)
        for variant in ["missing", "duplicate", "late", "backwards", "stale"]:
            with self.subTest(variant=variant):
                self.game.history = deepcopy(events)
                move = next(e for e in self.game.history if e["action"] == "move")
                if variant == "missing":
                    self.game.history.remove(move)
                elif variant == "duplicate":
                    self.game.history.insert(self.game.history.index(move), move)
                elif variant == "late":
                    move["time"] += 150
                elif variant == "backwards":
                    move["time"] -= 1
                else:
                    move["turn"] -= 1
                self.reject(a, "challenge")

    def test_timeout_challenge_reconstructs_deadline_and_actor(self):
        self.send(c, "move", self.box(c, "move:1", "-"))
        self.send(outsider, "timeout", now=self.game.deadline)
        self.reject(outsider, "challenge", now=170)
        for field, value in [("deadline", 9999), ("pending", [c]), ("missing", "vote")]:
            with self.subTest(field=field):
                original = self.game.result[field]
                self.game.result[field] = value
                self.reject(mod, "challenge", now=170)
                self.game.result[field] = original
        self.send(mod, "challenge", now=170)
        self.reject(mod, "challenge", now=170)

    def test_challenge_in_one_room_during_live_turn_in_another(self):
        self.night(a, b)
        self.vote(wolf)
        self.audit()
        self.start("parallel")
        self.send(a, "move", self.box(a, "move:1", "-"))
        live = deepcopy(self.game)
        self.room = "first"
        self.send(a, "challenge")
        self.reject(a, "challenge")
        self.room = "parallel"
        self.assertEqual(self.game, live)
        self.assertNotIn(a, self.game.pending)
