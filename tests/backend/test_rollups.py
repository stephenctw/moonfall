"""Exercise the same adapter and dishonest-game transcript as the devnet."""

import io
import json
import unittest
from contextlib import redirect_stdout
from copy import deepcopy
from unittest.mock import patch

from application.backend.registry import Registry
from infrastructure.cartesi.rollups import MAX_INPUT_BYTES, main, process
from tests.backend import transcript


def request(actor, command, index):
    return {
        "request_type": "advance_state",
        "data": {
            "metadata": {
                "msg_sender": actor.upper(),
                "chain_id": 31337,
                "block_timestamp": 10 + index,
                "input_index": index,
                "block_number": 100 + index,
            },
            "payload": "0x" + json.dumps(command).encode().hex(),
        },
    }


class RollupsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.accounts = [f"0x{i:040x}" for i in range(10, 16)]
        with redirect_stdout(io.StringIO()) as output:
            transcript.main("devnet", *cls.accounts)
        cls.commands = json.loads(output.getvalue())

    def test_large_inputs_only_route_to_archived_challenges(self):
        state = Registry()
        actor, create = self.commands[0]
        with self.assertRaises(ValueError):
            process(state, request(actor, create | {"padding": "x" * 4096}, 0))
        self.assertFalse(state.games)
        cmd = {"game": "devnet", "action": "challenge", "replay": "x" * 70000}
        with patch.object(state, "advance") as advance:
            with self.assertRaises(ValueError):
                process(state, request(actor, cmd, 1))
            state.settled["devnet"] = {}
            with self.assertRaises(ValueError):
                process(
                    state, request(actor, cmd | {"replay": "x" * MAX_INPUT_BYTES}, 2)
                )
            advance.assert_not_called()
            process(state, request(actor, cmd, 3))
            advance.assert_called_once_with(actor, cmd, 13, 3, 103)

    def test_opt_in_through_replay_and_wallet_challenge(self):
        registry = Registry()
        sessions = {who: f"0x{i:040x}" for i, who in enumerate(self.accounts, 100)}
        for index, (actor, command) in enumerate(deepcopy(self.commands)):
            sender = actor
            if command["action"] in ("create", "join"):
                command["session"] = sessions[actor]
            elif command["action"] != "challenge":
                sender = sessions[actor]
                command["owner"] = actor
            _, notice = process(registry, request(sender, command, index))
            self.assertEqual(notice["actor"], actor)
        self.assertFalse(registry.inspect("devnet")["sessions"])
        self.assertEqual(len(registry.games["devnet"].challenges), 1)
        self.assertEqual(notice["result"]["payouts"][self.accounts[0]], 0)

    def test_two_independent_registries_reach_same_challenged_result(self):
        left, right = Registry(), Registry()
        for index, (actor, cmd) in enumerate(self.commands):
            data = request(actor, cmd, index)
            endpoint, notice = process(left, data)
            self.assertEqual(endpoint, "notice")
            self.assertEqual(process(right, deepcopy(data)), (endpoint, notice))
            self.assertEqual(left.inspect("devnet"), right.inspect("devnet"))
        self.assertEqual(len(self.commands), 32)
        self.assertEqual(notice["action"], "challenge")
        result = notice["result"]
        self.assertEqual(result["index"], 30)
        self.assertEqual(result["block"], 130)
        self.assertEqual(result["time"], 40)
        self.assertEqual(result["status"], "invalid")
        self.assertEqual(result["payouts"][self.accounts[0]], 0)
        self.assertEqual(left.games["devnet"].challenges, [self.accounts[3]])

    def test_sender_from_metadata_overrides_payload_claim(self):
        state = Registry()
        for index, (actor, cmd) in enumerate(self.commands[:12]):
            process(state, request(actor, cmd, index))
        moderator, deal = self.commands[12]
        before = deepcopy(vars(state))
        with self.assertRaises(ValueError):
            process(state, request(self.accounts[1], {**deal, "actor": moderator}, 12))
        self.assertEqual(vars(state), before)
        process(state, request(moderator, deal, 13))
        self.assertEqual(state.games["devnet"].phase, "confirm")

    def test_malformed_inputs_rejected_without_terminating_dispatch_loop(self):
        actor, cmd = self.commands[0]
        cmd = dict(cmd, stake=0, fee=0)
        messages = []
        for payload in ["xx", "0xzz", "0xff", "0x", "0x7b", "0x" + "00" * 4097]:
            data = request(actor, cmd, 0)
            data["data"]["payload"] = payload
            messages.append(data)
        messages.append(request(actor, cmd, 6))
        messages.append(
            {
                "request_type": "inspect_state",
                "data": {"payload": "0x" + b"devnet".hex()},
            }
        )
        inputs = iter(messages)
        statuses, outputs = [], []

        def post(path, data):
            if path == "finish":
                statuses.append(data["status"])
                return json.dumps(next(inputs)).encode()
            outputs.append((path, json.loads(bytes.fromhex(data["payload"][2:]))))

        with (
            patch("infrastructure.cartesi.rollups.post", side_effect=post),
            self.assertRaises(StopIteration),
        ):
            main()
        self.assertEqual(statuses, ["accept"] + ["reject"] * 6 + ["accept", "accept"])
        self.assertEqual(outputs[:6], [("report", {"error": "Invalid game input"})] * 6)
        self.assertEqual(outputs[6][0], "notice")
        self.assertEqual(outputs[7][0], "report")
        self.assertEqual(outputs[7][1]["moderator"], "")
