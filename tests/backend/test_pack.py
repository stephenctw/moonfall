from application.backend.rules import winning_side
from tests.backend.pack_scenario import PackScenario
from tests.backend.scenario import MatchCase


class PackTest(PackScenario):
    def test_first_submission_wins_and_spent_witch_gets_no_report(self):
        self.hunt(self.villagers[0])
        self.step({self.c: "+"}, {})
        self.step({}, fallen=[])
        self.vote_out(self.wolves[0])
        self.send(self.mod, "check", "continue", self.now)
        self.hunt(self.h, spent=True)
        self.step({}, {self.h: "+"})
        self.step({self.h: self.wolves[-1]}, fallen=[self.h, self.wolves[-1]])
        self.assertEqual(self.audit()["winner"], "village")

    def test_reverse_order_self_attack_and_voted_hunter(self):
        self.hunt(self.wolves[-1], reverse=True)
        self.step({}, {})
        self.step({}, fallen=[self.wolves[-1]])
        self.vote_out(self.h, self.wolves[0])
        self.assertEqual(self.audit()["winner"], "village")

    def test_last_wolf_can_attack_self(self):
        self.hunt(self.wolves[1])
        self.step({}, {})
        self.step({}, fallen=[self.wolves[1]])
        self.vote_out(self.villagers[0])
        self.send(self.mod, "check", "continue", self.now)
        self.hunt(self.wolves[0])
        self.step({}, {})
        self.step({}, fallen=[self.wolves[0]])
        self.assertEqual(self.audit()["winner"], "village")

    def test_false_vision(self):
        self.hunt(self.h, lie=True)
        self.step({}, {self.h: "+"})
        self.step({}, fallen=[self.h])
        self.assertEqual(
            self.audit()["violations"][0]["reason"], "Invalid private report"
        )

    def test_poison_blocks_shot(self):
        self.hunt(self.h)
        self.step({self.c: self.h}, {})
        self.step({self.h: self.wolves[0]}, fallen=[self.h])
        self.assertEqual(self.audit()["violations"][0]["actor"], self.h)

    def test_self_heal_invalid(self):
        self.hunt(self.c)
        self.step({self.c: "+"}, {})
        self.step({}, fallen=[self.c])
        self.assertEqual(self.audit()["violations"][0]["actor"], self.c)

    def test_three_casualties_and_elimination_of_all_special_roles(self):
        self.hunt(self.h)
        self.step({self.c: self.s}, {self.h: "+"})
        self.step({self.h: self.c}, fallen=[self.h, self.s, self.c])
        self.assertEqual(self.audit()["winner"], "wolf")

    def test_parity_does_not_end_pack(self):
        self.assertFalse(
            winning_side(self.wolves + [self.h, self.villagers[0]], self.team)
        )
        self.assertEqual(
            winning_side(self.wolves + [self.h, self.s, self.c], self.team), "wolf"
        )

    def test_moderator_cannot_substitute_second_attack(self):
        self.hunt(self.villagers[0])
        self.step({}, {})
        self.step({}, fallen=[self.h])
        self.assertEqual(self.audit()["violations"][0]["reason"], "Wrong casualties")

    def test_invalid_first_attack_does_not_displace_valid_second(self):
        first, second = self.wolves
        self.step(
            {first: "-", second: self.h, self.s: first},
            {self.s: "W", self.c: self.index(self.h)},
        )
        self.step({}, {self.h: "+"})
        self.step({self.h: second}, fallen=[self.h, second])
        self.send(self.mod, "check", "continue")
        self.send(self.mod, "timeout", now=self.game.deadline)
        self.assertEqual([v["actor"] for v in self.game.result["violations"]], [first])

    def test_lying_about_attack_before_timeout_is_audited(self):
        first, second = self.wolves
        self.step(
            {first: self.h, second: self.c, self.s: first},
            {self.s: "W", self.c: self.index(self.c)},
        )
        self.send(self.mod, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["violations"][0]["actor"], self.mod)
        self.assertEqual(
            self.game.result["violations"][0]["reason"], "Invalid private report"
        )

    def test_poison_cannot_be_reused(self):
        self.hunt(self.villagers[0])
        self.step({self.c: self.villagers[1]}, {})
        self.step({}, fallen=self.villagers[:2])
        self.vote_out(self.wolves[0])
        self.send(self.mod, "check", "continue", self.now)
        self.hunt(self.h)
        self.step({self.c: self.villagers[2]}, {self.h: "+"})
        self.step({self.h: self.wolves[1]}, fallen=[self.h, self.wolves[1]])
        self.assertEqual(self.audit()["violations"][0]["actor"], self.c)

    def test_unauthorized_hunter_signal_is_moderator_fault(self):
        self.hunt(self.villagers[0])
        self.step({}, {self.h: "+"})
        self.step({self.h: self.wolves[0]}, fallen=[self.villagers[0], self.wolves[0]])
        self.assertEqual([v["actor"] for v in self.audit()["violations"]], [self.mod])

    def test_bad_player_order_cannot_mask_false_moderator_report(self):
        a, b = self.wolves
        self.step(
            {a: "?", b: self.h, self.s: b}, {self.s: "W", self.c: self.index(self.c)}
        )
        self.step({self.c: "+"}, {})
        self.step({}, fallen=[])
        violations = self.audit()["violations"]
        self.assertEqual([v["actor"] for v in violations], [a, self.mod])

    def test_report_box_reuse_in_next_window_is_detected(self):
        self.hunt(self.villagers[0])
        for p in self.game.alive:
            self.send(p, "move", self.box(p, "move:potion:1", "-"))
        self.send(self.mod, "kill", self.game.visions["hunt:1"])
        self.step({}, fallen=[self.villagers[0]])
        self.assertEqual(
            self.audit()["violations"][0]["reason"], "Invalid private report"
        )

    def test_day_shot_cannot_be_fabricated(self):
        self.hunt(self.villagers[0])
        self.step({self.c: "+"}, {})
        self.step({}, fallen=[])
        self.send(self.mod, "check", "continue")
        self.now = self.game.vote_opens
        for p in self.game.alive:
            self.send(p, "vote", self.h, self.now)
        self.step({}, fallen=[self.h, self.c])
        self.assertEqual(self.audit()["violations"][0]["reason"], "Wrong casualties")

    def test_late_vote_preserves_full_ballot_response_window(self):
        self.hunt(self.villagers[0])
        self.step({self.c: "+"}, {})
        self.step({}, fallen=[])
        self.send(self.mod, "check", "continue")
        now = self.game.vote_opens
        self.game.round_deadline = now + 1
        for p in self.game.alive:
            self.send(p, "vote", self.h, now)
        self.assertEqual(self.game.deadline, now + 150)
        self.assertGreaterEqual(self.game.round_deadline, now + 300)

    def test_underfunded_margin_or_mismatched_settings(self):
        self.reject(self.mod, "create", game="new", stake=2500, fee=101)
        self.reject(self.mod, "create", game="new", discussion=-1)
        self.reject(self.mod, "create", game="new", capacity=10)

    def test_equal_ballots_open_an_immediate_shortlist(self):
        target = self.villagers[0]
        self.hunt(target)
        self.step({self.c: "+"}, {})
        self.step({}, fallen=[])
        self.send(self.mod, "check", "continue")
        for p in self.game.alive:
            self.send(p, "vote", p, 40)
        self.assertEqual(self.game.revotes, 1)
        self.assertEqual(len(self.game.candidates), 3)
        self.assertEqual(self.game.vote_opens, 0)
        self.send(target, "vote", self.game.candidates[0], 40)

    def test_no_stake_timeout_checks_evidence(self):
        self.hunt(self.villagers[0])
        self.step({}, {})
        self.step({}, fallen=self.villagers[:1])
        self.send(self.mod, "check", "continue")
        deadline = self.game.deadline
        self.send(self.mod, "timeout", now=deadline)
        self.assertEqual(self.game.result["status"], "incomplete")
        self.assertEqual(sum(self.game.result["payouts"].values()), 0)
        self.send(self.wolves[0], "challenge", now=deadline + 1)


class ClassicDiscussion(MatchCase):
    def command(self, *args, **kwargs):
        return {**super().command(*args, **kwargs), "discussion": 60}

    def test_day_opens_on_chain_and_audits_the_original_cutoff(self):
        mod, wolf, a, b, *_ = self.players
        self.night(a)
        self.assertEqual(self.game.vote_opens, 70)
        self.reject(b, "vote", wolf, 69)
        for p in self.game.alive:
            self.send(p, "vote", wolf, 70)
        self.check(70)
        self.send(mod, "audit", self.key(mod), 70)
        self.assertEqual(self.game.result["winner"], "village")
        self.assertEqual(self.game.result["payouts"][b], 2900)
        self.send(b, "challenge", now=71)
