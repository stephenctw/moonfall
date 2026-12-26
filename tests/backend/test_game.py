import json
from copy import deepcopy

from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from infrastructure.cartesi.rollups import process
from tests.backend.scenario import MatchCase, a, b, c, d, mod, wolf


class GameTest(MatchCase):
    def test_revote(self):
        self.night(a)
        turn = self.game.turn
        for player, target in zip(self.game.alive, [wolf, b, wolf, b]):
            self.send(player, "vote", target)
        self.assertEqual(self.game.turn, turn + 1)
        self.assertEqual(self.game.candidates, [wolf, b])
        with self.assertRaises(ValueError):
            self.send(c, "vote", d)
        self.vote(wolf)
        self.assertEqual(self.audit()["winner"], "village")
        self.assertEqual(self.game.result["payouts"][a], 2900)
        self.assertEqual(self.game.result["payouts"]["deployer"], 600)

    def test_moderator_and_parallel_games(self):
        self.night(a, b)
        self.vote(wolf)
        result = self.audit()
        self.assertEqual(result["violations"][0]["expected"], a)
        self.assertEqual(result["payouts"][mod], 0)
        self.assertEqual(result["payouts"]["deployer"], 600)
        self.send(b, "challenge")
        frozen = deepcopy(self.game)
        self.start("second")
        self.night(a)
        self.vote(b)
        self.night(c)
        self.assertEqual(self.audit()["payouts"][wolf], 4400)
        self.start("third")
        self.assertEqual(frozen, self.state.games["first"])
        self.assertEqual(self.state.balances[a], 92500)

    def test_rejection_and_timeout(self):
        snapshot = deepcopy(self.game)
        for who, action, value in [
            (mod, "move", "00" * 29),
            (a, "kill", b),
            (a, "timeout", None),
        ]:
            with self.assertRaises(ValueError):
                self.send(who, action, value)
        self.assertEqual(snapshot, self.game)
        self.send(a, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["status"], "incomplete")
        self.assertEqual(self.game.result["payouts"][a], 0)

    def test_replay_detects_changed_votes(self):
        self.night(a)
        self.vote(wolf)
        event = next(e for e in self.game.history if e["action"] == "vote")
        event["actor"] = b
        with self.assertRaises(ValueError):
            self.audit()

    def test_inspect(self):
        kind, value = process(
            self.state, {"request_type": "inspect_state", "data": {"payload": "0x"}}
        )
        self.assertEqual(kind, "report")
        self.assertEqual(json.loads(json.dumps(value))["games"][0]["id"], self.room)

    def test_fee_guard(self):
        from application.backend.rewards import validate_stake

        validate_stake(0, 0)
        validate_stake(2500, 100)
        validate_stake(5000, 200)
        for amount, fee in [(100, 1), (2500, 101), (2500, 0), (5000, -5)]:
            with self.assertRaises(ValueError):
                validate_stake(amount, fee)

    def test_bounded_revotes(self):
        self.night(a)
        for _ in range(4):
            for p, t in zip(self.game.alive, [wolf, b, wolf, b]):
                self.send(p, "vote", t)
        self.assertEqual(self.game.phase, "reveal")
        self.assertIn(self.game.victim, [wolf, b])
        self.assertEqual(self.game.tiebreak["candidates"], [wolf, b])
        selected = self.game.victim
        self.send(selected, "reveal", self.key(selected))
        if selected != wolf:
            self.night(c)
        result = self.audit()
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["winner"], "village" if selected == wolf else "wolf")
        self.send(a, "challenge")

    def test_wrong_key_does_not_change_state(self):
        self.night(a)
        self.vote(wolf)
        with self.assertRaises(ValueError):
            self.send(mod, "audit", self.key(a))
        self.assertEqual(self.game.phase, "audit")
        self.assertEqual(self.audit()["status"], "verified")

    def test_partial_night_timeout_replay_and_no_double_charge(self):
        deadline = self.game.deadline
        for p in [a, b, c]:
            self.send(p, "move", self.box(p, "move:1", "-"), now=deadline - 1)
        self.assertEqual(self.game.pending, [wolf, d])
        self.assertEqual(self.game.deadline, deadline)
        with self.assertRaises(ValueError):
            self.send(d, "move", self.box(d, "move:1", "-"), now=deadline)
        self.send(mod, "timeout", now=deadline)
        result = self.game.result
        self.assertEqual(result["penalties"], {wolf: 2500, d: 2500})
        self.assertEqual(result["payouts"][a], 3600)
        self.assertEqual(result["payouts"][mod], 3600)
        self.assertEqual(sum(result["payouts"].values()), 15000)
        self.send(d, "challenge", now=deadline + 1)
        with self.assertRaises(ValueError):
            self.send(a, "timeout", now=deadline + 1)
        self.game.result["penalties"][wolf] = 0
        with self.assertRaises(ValueError):
            self.send(a, "challenge", now=deadline + 2)

    def test_round_limit_applies_to_all_missing_seats(self):
        deadline = self.game.round_deadline
        for p in self.game.alive:
            self.send(
                p, "move", self.box(p, "move:1", "1" if p == wolf else "-"), now=150
            )
        self.send(mod, "kill", a, now=290)
        self.send(a, "reveal", self.key(a), now=430)
        self.assertTrue(self.game.capped)
        self.assertEqual(self.game.deadline, deadline)
        self.send(c, "timeout", now=deadline)
        self.assertEqual(self.game.result["timeout"], "round")
        self.assertEqual(
            self.game.result["penalties"], dict.fromkeys(self.game.alive, 2500)
        )
        self.send(b, "challenge", now=deadline + 1)

    def test_revote_keeps_round_clock_and_ignores_dead_seats(self):
        self.night(a)
        end = self.game.round_deadline
        for actor, target in zip(self.game.alive, [wolf, b, wolf, b]):
            self.send(actor, "vote", target, now=120)
        self.assertEqual(self.game.round_deadline, end)
        self.assertEqual(self.game.deadline, 330)
        self.send(b, "vote", wolf, now=301)
        self.send(a, "timeout", now=330)
        self.assertEqual(self.game.result["pending"], [wolf, c, d])
        self.assertEqual(self.game.result["penalties"], {wolf: 2500, c: 2500, d: 2500})

    def test_missing_final_audit(self):
        self.night(a)
        self.vote(wolf)
        self.assertEqual(self.game.pending, [mod])
        self.send(c, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["payouts"][mod], 0)
        self.assertEqual(self.game.result["penalties"], {mod: 2500})
        self.assertEqual(self.game.result["payouts"]["deployer"], 600)
        self.send(a, "challenge", now=350)

    def test_reveal_timeout_only_targets_victim(self):
        self.night(a)
        for p in self.game.alive:
            self.send(p, "vote", wolf)
        self.assertEqual(self.game.pending, [wolf])
        self.send(a, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["penalties"], {wolf: 2500})
        self.assertEqual(self.game.result["payouts"][wolf], 0)

    def test_automatic_local_lobby_timeout(self):
        from unittest.mock import patch

        from infrastructure import practice as local

        self.room = "waiting"
        self.send(
            mod,
            "create",
            self.keys[mod]
            .public_key()
            .public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
            .hex(),
        )
        with (
            patch.object(local, "state", self.state),
            patch.object(local.time, "time", return_value=self.game.deadline),
        ):
            local.PracticeServer.service_actions(None)
            local.PracticeServer.service_actions(None)
        self.assertEqual(self.game.result["payouts"], {mod: 2500})
        self.assertFalse(self.game.result["penalties"])

    def test_moderator_misses_resolution(self):
        for p in self.game.alive:
            self.send(p, "move", self.box(p, "move:1", "1" if p == wolf else "-"))
        self.assertEqual(self.game.pending, [mod])
        self.send(b, "timeout", now=self.game.deadline)
        self.assertEqual(self.game.result["payouts"][mod], 0)
        self.send(mod, "challenge", now=165)

    def test_confirm_and_deal_timeouts(self):
        for phase in ("deal", "confirm"):
            self.register(phase)
            if phase == "confirm":
                self.send(
                    mod,
                    "deal",
                    {
                        p: self.box(p, "role", "W" if p == wolf else "V")
                        for p in self.game.seats
                    },
                )
                for p in [wolf, a, b, c]:
                    self.send(p, "confirm")
            self.send(a, "timeout", now=self.game.deadline)
            self.assertEqual(
                self.game.result["penalties"],
                {mod: 2500} if phase == "deal" else {d: 2500},
            )

    def test_next_round_gets_fresh_deadline(self):
        self.night(a)
        for p in self.game.alive:
            self.send(p, "vote", b, now=50)
        self.send(b, "reveal", self.key(b), now=100)
        self.assertEqual(self.game.round_deadline, 700)
        self.assertEqual(self.game.pending, [wolf, c, d])
        self.send(d, "timeout", now=self.game.deadline)
        self.assertEqual(
            self.game.result["penalties"], dict.fromkeys(self.game.alive, 2500)
        )
