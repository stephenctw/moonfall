"""The free table replays ordinary inputs against a fresh registry."""

from infrastructure.demo import simulate
from tests.backend.scenario import MatchCase, a, mod, wolf


class DemoTest(MatchCase):
    def setUp(self):
        self.inputs = []
        super().setUp()

    def submit(self, actor, action, value=None, now=10):
        self.inputs.append({"actor": actor, "command": self.command(action, value)})
        return super().submit(actor, action, value, now)

    def test_cheating_and_challenge(self):
        self.night(a, wolf)
        self.audit()
        self.send(a, "challenge")
        replay = simulate(self.inputs)
        self.assertEqual(simulate(self.inputs), replay)
        game = replay["game"]
        self.assertEqual(game["result"]["payouts"], self.game.result["payouts"])
        self.assertEqual(game["result"]["penalties"], {mod: 2500})
        self.assertEqual(game["challenges"], [a])
        self.assertEqual(replay["outputs"][-1]["action"], "challenge")
        self.assertEqual(game["history"][-1]["time"], len(self.inputs) - 2)

    def test_no_shared_balances_or_rooms(self):
        short = simulate(self.inputs[:1])
        self.assertEqual(list(short["game"]["keys"]), [mod])
        self.assertEqual(short, simulate(self.inputs[:1]))
        with self.assertRaises(ValueError):
            simulate(self.inputs[1:])

    def test_rejects_settlement_mixed_rooms_and_large_batches(self):
        for batch in (
            [],
            self.inputs[:1] * 81,
            self.inputs + [{"command": {"game": self.room, "action": "settle"}}],
            self.inputs + [{"command": {"game": "another", "action": "create"}}],
        ):
            with self.assertRaises(ValueError):
                simulate(batch)
