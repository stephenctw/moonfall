from application.backend.pack import assignment, outcome
from application.backend.registry import Registry
from tests.backend.scenario import MatchCase


class PackTest(MatchCase):
    stake = 0
    players = tuple(f"0x{i:040x}" for i in range(9))

    def command(self, *args, **kwargs):
        return {**super().command(*args, **kwargs), "capacity": 9, "discussion": 30}

    def setUp(self):
        self.state = Registry()
        self.register("festival", 9)
        self.draw()
        self.mod = self.players[0]
        self.team = assignment(self.game, self.key(self.mod))
        self.send(self.mod, "deal", self.roles([self.team[p] for p in self.game.seats]))
        for p in self.game.seats:
            self.send(p, "confirm")
        self.wolves = [p for p, r in self.team.items() if r == "W"]
        self.villagers = [p for p, r in self.team.items() if r == "V"]
        self.special = {r: p for p, r in self.team.items()}

    def dawn(self, target, ward, shot, now, cheat=False):
        g = self.game
        orders = {
            self.special["C"]: ward,
            self.special["S"]: self.wolves[-1],
            self.special["H"]: shot,
        }
        orders.update({p: target for p in self.wolves})
        for p in g.alive:
            choice = str(g.seats.index(orders[p])) if p in orders else "-"
            self.send(p, "move", self.box(p, f"move:{g.round}", choice), now)
        fallen = outcome(g, self.team, orders)
        visions = {
            p: self.box(
                p,
                f"vision:{g.round}",
                ("V" if cheat else "W") if p == self.special["S"] else "-",
            )
            for p in g.alive
        }
        self.send(self.mod, "kill", {"fallen": fallen, "visions": visions}, now)

    def test_two_wolves_and_private_reports(self):
        self.assertEqual(len(self.wolves), 2)
        target = self.villagers[0]
        self.dawn(target, target, self.wolves[-1], 10)
        self.assertEqual(self.game.fallen, [])
        self.send(self.mod, "check", "continue", 10)
        self.reject(target, "vote", self.wolves[0], 39)
        for p in self.game.alive:
            self.send(p, "vote", self.wolves[0], 40)
        self.send(self.mod, "check", "continue", 40)
        self.dawn(self.special["H"], target, self.wolves[1], 41)
        self.assertEqual(self.game.fallen, [self.special["H"], self.wolves[1]])
        self.send(self.mod, "check", "finish", 42)
        self.send(self.mod, "audit", self.key(self.mod), 42)
        self.assertEqual(self.game.result["winner"], "village")
        self.send(target, "challenge", now=43)

    def test_false_vision(self):
        self.dawn(self.special["H"], self.villagers[0], self.wolves[0], 10, True)
        self.send(self.mod, "check", "finish")
        self.send(self.mod, "audit", self.key(self.mod))
        self.assertEqual(
            self.game.result["violations"][0]["reason"], "Invalid Seer report"
        )

    def test_no_paid_pack_or_mismatched_settings(self):
        self.reject(self.mod, "create", game="new", stake=2500, fee=100)
        self.reject(self.mod, "create", game="new", discussion=-1)
        self.reject(self.mod, "create", game="new", capacity=10)

    def test_equal_ballots_open_an_immediate_shortlist(self):
        target = self.villagers[0]
        self.dawn(target, target, self.wolves[0], 10)
        self.send(self.mod, "check", "continue")
        for p in self.game.alive:
            self.send(p, "vote", p, 40)
        self.assertEqual(self.game.revotes, 1)
        self.assertEqual(len(self.game.candidates), 3)
        self.assertEqual(self.game.vote_opens, 0)
        self.send(target, "vote", self.game.candidates[0], 40)

    def test_hunt_priority_rotates(self):
        first, last = self.wolves
        live = self.game.alive
        orders = {first: self.villagers[0], last: self.villagers[1]}
        for wolf in (first, last):
            self.game.round = live.index(wolf) + 1
            self.assertEqual(outcome(self.game, self.team, orders), [orders[wolf]])

    def test_false_casualties_detected_even_when_moderator_calls_a_win(self):
        target = self.villagers[0]
        for p in self.game.alive:
            order = "-" if self.team[p] == "V" else str(self.game.seats.index(target))
            self.send(p, "move", self.box(p, "move:1", order))
        visions = {
            p: self.box(p, "vision:1", "V" if self.team[p] == "S" else "-")
            for p in self.game.alive
        }
        self.reject(self.mod, "kill", {"fallen": [target, target], "visions": visions})
        self.reject(self.mod, "kill", {"fallen": [], "visions": {}})
        self.send(self.mod, "kill", {"fallen": self.wolves, "visions": visions})
        self.send(self.mod, "check", "finish")
        self.send(self.mod, "audit", self.key(self.mod))
        self.assertEqual(
            self.game.result["violations"],
            [{"actor": self.mod, "reason": "Wrong night casualties", "turn": 6}],
        )
        self.send(target, "challenge")

    def test_no_stake_timeout_checks_evidence(self):
        self.dawn(self.villagers[0], self.villagers[1], self.wolves[0], 10)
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
