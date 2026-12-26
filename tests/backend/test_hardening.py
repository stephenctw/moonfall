import json
import random

from application.backend.game import Phase
from application.backend.registry import Registry
from infrastructure.tokens.assets import UNIT, config
from tests.backend.scenario import MatchCase, a, b, c, mod, wolf


class Hardening(MatchCase):
    def test_join_binds_fee_and_stake(self):
        self.register("terms", 1)
        key = self.public_key(a)
        for wrong in (
            {"stake": 0},
            {"fee": 99},
            {"fee": 100.0},
            {"stake": True},
            {"fee": None},
        ):
            self.reject(a, "join", key, **wrong)
        for field in ("stake", "fee"):
            cmd = self.command("join", key)
            del cmd[field]
            with self.assertRaises(ValueError):
                self.state.advance(a, cmd, 10)
        self.send(a, "join", key)

    def test_no_short_ballots(self):
        g = self.game
        g.alive = [a, b]
        g.votes = {b: a}
        for window in (1, 29, 30, 59, 60, 89, 90):
            g.round_deadline = 100 + window
            g.transition(Phase.VOTE, 100)
            if window < 90:
                self.assertEqual(g.phase, Phase.AUDIT)
                self.assertEqual(g.pending, [mod])
                self.assertEqual(g.deadline, 430)
            else:
                self.assertEqual(g.due, 160)
                self.assertEqual(g.penalties(), {a: self.stake})

    def test_late_timeout_cannot_extend_review(self):
        due = self.game.deadline
        self.submit(a, "timeout", now=due + 200)
        self.assertEqual(self.game.deadline, due + 330)
        self.reject(mod, "audit", self.key(mod), now=due + 330)
        self.submit(b, "timeout", now=due + 330)
        self.submit(c, "challenge", now=due + 331)
        self.assertEqual(self.game.result["payouts"][mod], 0)

    def test_moderator_can_supply_late_keeper_evidence(self):
        now = self.game.deadline + 200
        self.submit(mod, "audit", self.key(mod), now=now)
        self.submit(b, "challenge", now=now + 1)
        self.assertEqual(self.game.result["payouts"][mod], 14400)

    def funded(self):
        self.state = Registry(config())
        self.state.balances = dict.fromkeys(self.players, 25000)
        self.state.assets.deposited = 150000 * UNIT
        self.start("funded")

    def test_withheld_audit_slashes_bond_without_winner_bonus(self):
        self.funded()
        self.night(a)
        self.vote(wolf)
        self.submit(c, "timeout", now=self.game.deadline)
        self.submit(b, "challenge", now=self.game.result["time"] + 1)
        self.assertEqual(
            self.game.result["payouts"],
            {**dict.fromkeys(self.players[1:], 2880), mod: 0, "deployer": 600},
        )
        self.assertEqual(self.state.balances[mod], 22500)
        totals = self.state.inspect("@accounting")
        self.assertEqual(int(totals["profit"]), 600 * UNIT)
        for k in ("difference", "locked"):
            self.assertEqual(totals[k], "0")

    def test_lobby_page_and_wallet_filter(self):
        for i in range(22):
            self.stake = 0
            self.register(f"more-{i}", 1)

        def view(**query):
            return self.state.inspect("?" + json.dumps(query))

        self.assertEqual(len(view()["games"]), 20)
        self.assertEqual(len(view(page=1)["games"]), 3)
        mine = view(who=a, mine=True)
        self.assertEqual(mine["total"], 1)
        self.assertEqual(mine["locked"], 2500)
        self.assertEqual(set(mine["balances"]), {a, "deployer"})
        self.assertEqual(mine["turns"][0]["id"], "first")
        self.assertEqual(view(who=mod)["locked"], 2500)

    def test_randomized_settlements(self):
        rng = random.Random(559)
        for _ in range(50):
            self.funded()
            victim, other = rng.sample(self.players[2:], 2)
            mode = rng.choice(["honest", "lie", "missing", "interrupt"])
            if mode == "interrupt":
                self.send(a, "timeout", now=self.game.deadline)
            else:
                self.night(victim, other if mode == "lie" else victim)
                self.vote(wolf)
                if mode == "missing":
                    self.submit(a, "timeout", now=self.game.deadline)
                else:
                    self.audit()
            if mode == "honest":
                self.assertEqual(
                    self.state.balances,
                    {mod: 25300, wolf: 22500, **dict.fromkeys(self.players[2:], 25400)},
                )
                self.assertEqual(self.state.assets.profit, 600 * UNIT)
            elif mode in ("lie", "missing"):
                self.assertEqual(self.state.balances[mod], 22500)
            self.assertEqual(self.state.inspect("@accounting")["difference"], "0")
            self.submit(c, "challenge", now=1000)
            self.assertEqual(self.state.inspect("@accounting")["difference"], "0")

    def test_each_seat_can_draw_moderator_and_be_challenged(self):
        from application.backend.crypto import drawn_moderator
        from tests.backend.scenario import players

        for chosen in players:
            self.state = Registry()
            self.register("dice", count=0)
            keys = {p: self.public_key(p) for p in players}
            for i in range(1000):
                self.seeds[a] = f"{i:064x}"
                if drawn_moderator(self.room, keys, self.seeds) == chosen:
                    break
            for i, p in enumerate(players):
                self.send(p, "join" if i else "create", keys[p])
            self.assertEqual(self.game.moderator, "")
            self.assertEqual(set(self.state.balances.values()), {97500})
            self.reject(a, "draw", "ab" * 32)
            for p in reversed(players):
                self.send(p, "draw", self.seeds[p])
                self.reject(p, "draw", self.seeds[p])
            self.assertEqual(self.game.moderator, chosen)
            self.assertEqual(self.game.alive, [p for p in players if p != chosen])
            self.submit(a, "timeout", now=self.game.deadline)
            self.assertEqual(self.game.result["payouts"][chosen], 0)
            self.submit(b, "challenge", now=200)

    def test_missing_draw_opening_charges_only_absentee(self):
        self.register("aborted", open_draw=False)
        for p in self.players[:-1]:
            self.send(p, "draw", self.seeds[p])
        self.submit(a, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["penalties"], {self.players[-1]: 2500})
        self.assertEqual(sum(self.game.result["payouts"].values()), 15000)
        self.submit(a, "challenge", now=200)

    def test_late_night_move_and_dishonest_move_forfeit_once_each(self):
        for p in self.game.alive:
            if p != a:
                move = "1" if p in (wolf, b) else "-"
                self.send(p, "move", self.box(p, "move:1", move))
        end = self.game.deadline
        for when in (end, end + 1):
            self.reject(a, "move", self.box(a, "move:1", "-"), now=when)
        self.send(c, "timeout", now=end + 1)
        self.assertEqual(self.game.result["penalties"], {a: 2500, b: 2500})
        self.assertEqual(
            self.game.result["payouts"],
            {**{p: 0 if p in (a, b) else 3600 for p in self.players}, "deployer": 600},
        )
        self.send(c, "challenge", now=end + 2)

    def test_entire_draw_abandoned_no_eligible_recipients(self):
        self.register("silent", open_draw=False)
        self.send(c, "timeout", now=self.game.deadline)
        self.assertEqual(
            self.game.result["payouts"],
            {**dict.fromkeys(self.players, 2400), "deployer": 600},
        )
