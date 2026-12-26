"""State-machine invariants over complete vote and timeout combinations."""

from copy import deepcopy
from itertools import product

from application.backend.registry import Registry
from application.backend.rewards import INITIAL
from tests.backend.scenario import MatchCase, a, b, c, d, mod, wolf

outsider = "0x" + "f" * 40


class BallotTest(MatchCase):
    def check_ballots(self):
        # Compute the expected plurality directly from the ballots, independent
        # of the engine's counters. Reuse exactly the same starting state.
        before = deepcopy(self.state)
        candidates = self.game.candidates
        voters = self.game.alive
        turn = self.game.turn
        for ballot in product(candidates, repeat=len(voters)):
            with self.subTest(ballot=tuple(p[-1] for p in ballot)):
                self.state = deepcopy(before)
                for player, target in zip(voters, ballot):
                    self.send(player, "vote", target)
                most = max(map(ballot.count, candidates))
                leaders = [p for p in candidates if ballot.count(p) == most]
                self.assertEqual(self.game.turn, turn + 1)
                self.assertEqual(self.game.votes, {})
                if len(leaders) == 4:
                    self.assertEqual(len(self.game.candidates), 3)
                    self.assertTrue(set(self.game.candidates) < set(leaders))
                else:
                    self.assertEqual(self.game.candidates, leaders)
                if len(leaders) > 1:
                    self.assertEqual(self.game.phase, "vote")
                    self.assertEqual(self.game.pending, voters)
                    self.assertEqual(self.game.alive, voters)
                else:
                    self.assertEqual(self.game.phase, "reveal")
                    self.assertEqual(self.game.pending, leaders)
                    self.assertEqual(set(self.game.alive), set(voters) - set(leaders))

    def test_every_four_player_ballot(self):
        self.night(a)
        self.check_ballots()

    def test_every_two_candidate_runoff(self):
        self.night(a)
        for p, target in zip(self.game.alive, [wolf, d, d, wolf]):
            self.send(p, "vote", target)
        self.assertEqual(self.game.candidates, [wolf, d])
        self.check_ballots()

    def test_revote_rejects_delayed_votes_and_ineligible_candidates(self):
        self.night(a)
        first = self.game.turn
        for p, target in zip(self.game.alive, [wolf, d, d, wolf]):
            self.send(p, "vote", target)
        self.reject(c, "vote", d, turn=first)
        self.reject(c, "vote", b)
        self.send(c, "vote", d)
        self.reject(c, "vote", wolf)
        self.assertEqual(self.game.pending, [wolf, b, d])

    def test_four_way_tie_shortlists_three_and_all_four_vote(self):
        self.night(a)
        before = deepcopy(self.state)
        shortlists = set()
        for reverse in (False, True):
            self.state = deepcopy(before)
            for p in sorted(self.game.alive, reverse=reverse):
                self.send(p, "vote", p)
            self.assertEqual(self.game.phase, "vote")
            self.assertEqual(self.game.pending, self.game.alive)
            self.assertEqual(len(self.game.candidates), 3)
            shortlists.add(tuple(self.game.candidates))
            (excluded,) = set(self.game.alive) - set(self.game.candidates)
            self.reject(excluded, "vote", excluded)
            self.check_ballots()
        self.assertEqual(len(shortlists), 1)

    def test_tiebreak_ignores_vote_order_and_replays(self):
        self.night(a)
        before = deepcopy(self.state)
        selected = set()
        for reverse in (False, True):
            self.state = deepcopy(before)
            for _ in range(4):
                for p in sorted(self.game.alive, reverse=reverse):
                    self.send(p, "vote", wolf if p in (wolf, c) else b)
            self.assertEqual(self.game.phase, "reveal")
            victim = self.game.victim
            selected.add(victim)
            self.send(victim, "reveal", self.key(victim))
            if victim != wolf:
                self.night(c)
            result = self.audit()
            self.assertEqual(result["winner"], "village" if victim == wolf else "wolf")
            self.assertEqual(result["payouts"][mod], 2800)
        self.assertEqual(len(selected), 1)
        self.reject(c, "vote", d)
        self.reject(mod, "audit", self.key(mod))
        self.reject(c, "timeout", now=1000)
        self.send(c, "challenge")


class DeadlineTest(MatchCase):
    def test_all_night_participation_subsets(self):
        before = deepcopy(self.state)
        for flags in product([True, False], repeat=5):
            with self.subTest(submitted=flags):
                self.state = deepcopy(before)
                pending = []
                for p, submitted in zip(self.game.seats, flags):
                    if submitted:
                        self.send(
                            p, "move", self.box(p, "move:1", "1" if p == wolf else "-")
                        )
                    else:
                        pending.append(p)
                if not pending:
                    self.assertEqual(self.game.phase, "resolve")
                    self.assertEqual(self.game.pending, [mod])
                    continue
                self.send(outsider, "timeout", now=160)
                result = self.game.result
                self.assertEqual(result["pending"], pending)
                self.assertEqual(
                    result["penalties"],
                    {p: 2500 for p in pending},
                )
                self.assertEqual(sum(result["payouts"].values()), 15000)
                self.assertEqual(
                    result["payouts"][mod],
                    14400 // (6 - len(pending)),
                )
                self.assertEqual(result["payouts"]["deployer"], 600)
                self.send(wolf, "challenge", now=161)

    def test_grace_window_and_exact_cutoff(self):
        due = self.game.due
        end = self.game.deadline
        self.assertEqual(end - due, 30)
        for p, now in zip([a, b, c], [due - 1, due, end - 1]):
            self.send(p, "move", self.box(p, "move:1", "-"), now=now)
        self.reject(c, "timeout", now=end - 1)
        self.reject(d, "move", self.box(d, "move:1", "-"), now=end)
        self.send(c, "timeout", now=end)
        self.assertEqual(self.game.result["pending"], [wolf, d])

    def test_early_timestamp_cannot_extend_a_turn(self):
        self.send(a, "move", self.box(a, "move:1", "-"), now=50)
        self.reject(b, "move", self.box(b, "move:1", "-"), now=49)
        self.send(b, "move", self.box(b, "move:1", "-"), now=50)

    def test_lobby_expiry_at_every_occupancy(self):
        for count in range(1, 6):
            with self.subTest(count=count):
                self.register(f"waiting-{count}", count=count)
                self.reject(d, "join", self.public_key(d), now=1810)
                self.send(outsider, "timeout", now=1810)
                self.assertEqual(self.game.result["penalties"], {})
                self.assertEqual(
                    sum(self.game.result["payouts"].values()),
                    2500 + (count - 1) * 2500,
                )
                self.send(mod, "challenge", now=1811)


class GuardTest(MatchCase):
    def test_registration_identity_and_key_uniqueness(self):
        self.register("join", count=2)
        self.reject(mod, "create", self.public_key(a))
        self.reject(wolf, "join", self.public_key(a))
        self.reject(a, "join", self.public_key(wolf))
        for key in ["00" * 65, "123", {}, None]:
            self.reject(a, "join", key)
        for p in [a, b, c, d]:
            self.send(p, "join", self.public_key(p))
        self.draw()
        self.assertEqual(self.game.phase, "deal")
        self.reject(outsider, "join", self.public_key(a))

    def test_only_exact_roster_and_moderator_can_deal(self):
        self.register("deal")
        boxes = self.roles()
        self.reject(a, "deal", boxes)
        for bad in [
            None,
            [],
            {},
            {**boxes, mod: boxes[a]},
            {**boxes, b: "ff"},
            {p: v for p, v in boxes.items() if p != a},
        ]:
            self.reject(mod, "deal", bad)
        self.send(mod, "deal", boxes)
        self.reject(mod, "deal", boxes)
        for p in [mod, outsider]:
            self.reject(p, "confirm")
        self.send(a, "confirm")
        self.reject(a, "confirm")

    def test_cannot_skip_phases_or_masquerade_as_another_seat(self):
        self.reject(mod, "kill", a)
        self.reject(a, "vote", wolf)
        self.reject(a, "reveal", self.key(a))
        self.reject(a, "audit", self.key(mod))
        for actor in [outsider, mod]:
            self.reject(actor, "move", "00" * 29)
        self.send(a, "move", self.box(a, "move:1", "-"))
        self.reject(a, "move", "00" * 29)
        for p in self.game.pending:
            self.send(p, "move", self.box(p, "move:1", "1" if p == wolf else "-"))
        self.reject(wolf, "kill", a)
        self.reject(mod, "kill", mod)
        self.reject(mod, "kill", outsider)
        self.send(mod, "kill", a)
        self.reject(mod, "kill", b)
        self.reject(mod, "reveal", self.key(a))
        self.reject(a, "reveal", self.key(b))
        self.send(a, "reveal", self.key(a))
        for p in [mod, outsider, a]:
            self.reject(p, "vote", wolf)
            self.reject(wolf, "vote", p)
        self.vote(b)
        for p in [a, b]:
            self.reject(p, "move", "00" * 29)
        self.orders(c)
        self.reject(mod, "kill", a)

    def test_invalid_envelopes_are_atomic(self):
        for fields in [
            {"version": True},
            {"version": 1.0},
            {"version": "1"},
            {"version": 2},
            {"turn": True},
            {"turn": 4.0},
            {"turn": None},
            {"game": "unknown"},
            {"game": "bad room"},
            {"game": "x" * 33},
            {"game": None},
        ]:
            with self.subTest(fields=fields):
                self.reject(a, "move", self.box(a, "move:1", "-"), **fields)

    def test_closed_room_rejects_every_gameplay_command(self):
        self.night(a)
        self.vote(wolf)
        self.audit()
        for action in [
            "create",
            "join",
            "deal",
            "confirm",
            "move",
            "kill",
            "vote",
            "reveal",
            "audit",
            "timeout",
            "settle",
        ]:
            with self.subTest(action=action):
                self.reject(mod, action)

    def test_insufficient_bond_cannot_overdraw_or_lock_free_play(self):
        self.state = Registry()
        self.stake = 20000
        self.state.balances[mod] = self.stake
        self.register("all-in", count=1)
        self.assertEqual(self.state.balances[mod], 0)
        self.room = "another"
        self.reject(mod, "create", self.public_key(mod))
        self.stake = 0
        self.start("practice")
        self.night(a)
        self.vote(wolf)
        result = self.audit()
        self.assertEqual(result["status"], "verified")
        self.assertTrue(all(n == 0 for n in result["payouts"].values()))
        self.assertEqual(self.state.balances, {mod: 0})

    def test_full_room_locks_exactly_one_deposit_per_seat(self):
        self.assertEqual(
            self.state.balances,
            {mod: INITIAL - 2500, **{p: INITIAL - 2500 for p in self.game.seats}},
        )
        self.night(a)
        self.vote(b)
        self.night(c)
        self.assertEqual(
            self.audit()["payouts"],
            {
                mod: 2800,
                wolf: 4400,
                a: 1800,
                b: 1800,
                c: 1800,
                d: 1800,
                "deployer": 600,
            },
        )
