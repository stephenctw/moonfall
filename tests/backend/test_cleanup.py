"""Settlement must remove live room data without losing funds or replay rights."""

import json
import tempfile
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from application.backend.registry import Registry
from infrastructure.cartesi.rollups import emit, process
from infrastructure.practice import PracticeRegistry
from infrastructure.tokens.assets import config
from tests.backend.scenario import MatchCase, a, b, c, mod, wolf
from tests.backend.test_rollups import request


class CleanupTests(MatchCase):
    def test_restart_reads_historical_reveal_but_new_turns_require_moderator(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "practice.db"
            self.state = PracticeRegistry(path)
            self.start("upgrade")
            self.orders(a)
            self.send(mod, "kill", a)
            self.game.legacy_reveals = self.game.turn
            self.send(a, "reveal", self.key(a))
            self.state.db.close()
            self.state = PracticeRegistry(path)
            self.assertEqual(self.game.phase, "vote")
            for p in self.game.alive:
                self.send(p, "vote", wolf)
            with self.assertRaises(ValueError):
                self.send(wolf, "reveal", self.key(wolf))
            self.check()
            self.assertEqual(self.audit()["winner"], "village")
            self.state.db.close()
            self.state = PracticeRegistry(path)
            self.addCleanup(self.state.db.close)
            self.send(b, "challenge")
            self.assertEqual(self.game.result["winner"], "village")

    def test_journal_preserves_old_and_new_tie_rules(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "practice.db"
            self.state = PracticeRegistry(path)
            self.start("old")
            self.game.legacy_ties = True
            with self.state.db:
                self.state.db.execute(
                    "UPDATE inputs SET body=json_remove(body, '$.ballot_rules')"
                )
            self.night(a)
            for _ in range(4):
                for p in self.game.alive:
                    self.send(p, "vote", p)
            self.assertEqual(self.game.result["status"], "incomplete")
            self.start("new")
            self.night(a)
            for p in self.game.alive:
                self.send(p, "vote", p)
            expected = self.game.candidates
            self.assertEqual(len(expected), 3)
            self.state.db.close()
            self.state = PracticeRegistry(path)
            self.addCleanup(self.state.db.close)
            self.assertEqual(self.game.candidates, expected)
            self.room = "old"
            self.send(c, "challenge")
            self.assertEqual(self.game.result["status"], "incomplete")

    def test_practice_preserves_interleaved_game_and_reserved_id(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "practice.db"
            self.state = PracticeRegistry(path)
            self.start("survivor")
            self.start("paid")
            self.night(a)
            self.vote(wolf)
            self.audit()
            self.send(c, "settle")
            self.assertEqual(
                self.state.inspect("paid"), {"id": "paid", "settled": True}
            )
            self.assertEqual(list(self.state.games), ["survivor"])
            with self.assertRaises(ValueError):
                self.send(mod, "create", self.public_key(mod))
            self.state.db.close()
            restored = PracticeRegistry(path)
            try:
                self.assertEqual(restored.inspect(), self.state.inspect())
                self.assertEqual(
                    restored.inspect("survivor"), self.state.inspect("survivor")
                )
                self.assertEqual(restored.settled, self.state.settled)
            finally:
                restored.db.close()

    def test_chain_settlement_retains_only_challenge_receipt(self):
        for timeout in (False, True):
            self.state = Registry(config())
            self.state.balances = dict.fromkeys(self.players, 25000)
            self.start("game")
            if timeout:
                self.submit(a, "timeout", now=self.game.deadline)
            else:
                self.night(a, b)
                self.vote(wolf)
            notice = self.submit(
                mod, "audit", self.key(mod), now=160 if timeout else 10
            )
            challenge = self.command("challenge")
            with patch(
                "infrastructure.cartesi.rollups.post", return_value=b'{"index":73}'
            ) as post:
                emit(self.state, "notice", notice)
            payload = post.call_args.args[1]["payload"]
            replay = json.loads(bytes.fromhex(payload[2:]))["replay"]
            self.assertEqual(self.state.inspect()["games"], [])
            self.assertFalse(self.state.sessions)
            receipt = self.state.inspect("game")
            self.assertEqual(receipt["output"], 73)
            self.assertNotIn("history", receipt)
            before = deepcopy(self.state.balances)
            for invalid in (None, replay + " "):
                with self.assertRaises(ValueError):
                    process(
                        self.state, request(a, dict(challenge, replay=invalid), 200)
                    )
            data = request(a, dict(challenge, replay=replay), 200)
            with patch(
                "infrastructure.cartesi.rollups.post", return_value=b'{"index":74}'
            ):
                emit(self.state, *process(self.state, data))
            self.assertEqual(self.state.inspect("game")["challenges"], [a])
            self.assertEqual(self.state.inspect("game")["output"], 73)
            with self.assertRaises(ValueError):
                process(self.state, data)
            process(self.state, request(b, dict(challenge, replay=replay), 202))
            self.assertEqual(self.state.balances, before)
            stats = self.state.inspect("@statistics")
            self.assertEqual((stats["settled"], stats["active"]), (1, 0))
            self.assertEqual((stats["challenged"], stats["challenges"]), (1, 2))
            amounts = notice["result"]["payouts"]
            self.assertEqual(int(stats["fees"]), amounts.get("deployer", 0))
            self.assertEqual(
                int(stats["returns"]) + int(stats["fees"]), sum(amounts.values())
            )
            self.assertFalse(self.state.games)

    def test_clock_correction_cannot_backdate_practice_inputs(self):
        from infrastructure import practice as local

        with (
            patch.object(local, "state", self.state),
            patch.object(local.time, "time", return_value=1),
        ):
            self.assertEqual(local.practice_time(), 10)

    def test_wallet_query_discards_only_retired_rooms(self):
        self.state = PracticeRegistry()
        try:
            self.register("expired", count=1)
            self.send(a, "timeout", now=self.game.deadline)
            self.send(a, "settle")
            self.register("live", count=2)
            reply = self.state.inspect('?{"watch":["expired","live","not-indexed"]}')
            self.assertEqual(reply["cleared"], ["expired"])
            self.assertEqual(
                self.state.db.execute("SELECT COUNT(*) FROM inputs").fetchone()[0], 2
            )
        finally:
            self.state.db.close()

    def test_deadline_pages_match_full_views_without_wallet_data(self):
        state = Registry(config())
        for n in range(135):
            room = deepcopy(self.game)
            room.id = str(n)
            state.games[room.id] = room
        pages = [
            state.inspect("?" + json.dumps({"deadlines": True, "page": n}))
            for n in range(3)
        ]
        self.assertEqual([len(p["games"]) for p in pages], [128, 7, 0])
        self.assertEqual(pages[0]["assets"], state.assets.settings)
        rows = [g for page in pages for g in page["games"]]
        self.assertEqual([r["id"] for r in rows], list(state.games))
        for row in rows:
            self.assertEqual(set(row), {"id", "phase", "turn", "deadline"})
            self.assertEqual(row["deadline"], self.game.deadline)
