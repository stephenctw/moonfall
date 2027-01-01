import json
import unittest
from dataclasses import asdict

from application.backend.registry import Registry
from infrastructure.cartesi.verify_match import check
from infrastructure.tokens.assets import UNIT, config
from tests.backend import pack_scenario, transcript


class RegistrationRecovery(unittest.TestCase):
    def test_all_incomplete_rosters_refund_without_host_cut(self):
        classic = transcript.completed("classic")
        pack = pack_scenario.PaidPackScenario()
        pack.setUp()
        for inputs, size in ((classic.commands, 6), (pack.inputs, 9)):
            roster = [who for who, _ in inputs[:size]]
            for count in range(1, size):
                with self.subTest(size=size, count=count):
                    state = Registry(config())
                    state.balances = dict.fromkeys(roster, 2500)
                    state.assets.deposited = size * 2500 * UNIT
                    room = inputs[0][1]["game"]
                    for index, (who, cmd) in enumerate(inputs[:count]):
                        state.advance(
                            who,
                            dict(cmd, roster=roster),
                            10,
                            index,
                        )
                    game = state.games[room]
                    deadline = game.deadline
                    timeout = {
                        "game": room,
                        "version": 1,
                        "action": "timeout",
                        "turn": game.turn,
                    }
                    with self.assertRaises(ValueError):
                        state.advance(roster[0], timeout, deadline - 1)
                    # A transaction sent in time can be included after registration closes.
                    with self.assertRaises(ValueError):
                        state.advance(
                            inputs[count][0],
                            dict(inputs[count][1], roster=roster),
                            deadline,
                        )
                    state.advance(roster[0], timeout, deadline + 60, size)
                    game = state.games[room]
                    self.assertEqual(game.result["penalties"], {})
                    self.assertEqual(
                        game.result["payouts"], dict.fromkeys(roster[:count], 2500)
                    )
                    self.assertEqual(state.balances, dict.fromkeys(roster, 2500))
                    self.assertEqual(state.assets.profit, 0)
                    self.assertEqual(state.inspect("@accounting")["difference"], "0")
                    raw = json.dumps(asdict(game))
                    self.assertEqual(check(raw.encode())["status"], "incomplete")
                    state.release(room, size, raw)
                    with self.assertRaises(ValueError):
                        state.advance(roster[0], timeout, deadline + 61)
                    self.assertEqual(state.balances, dict.fromkeys(roster, 2500))
