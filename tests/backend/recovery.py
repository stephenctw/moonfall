"""Crash only a disposable practice server, never a developer's running game."""

import json
import multiprocessing
import tempfile
import unittest
from contextlib import contextmanager
from http.client import RemoteDisconnected
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from infrastructure import practice as local
from tests.backend.transcript import completed


def serve(path, ready, crash_after_payment):
    local.state = local.PracticeRegistry(path)

    class Handler(local.Handler):
        def reply(self, value, status=200):
            if crash_after_payment and self.path == "/play" and value.get("settled"):
                # Simulate losing the response after SQLite has committed.
                ready.send("committed")
                ready.recv()
            return super().reply(value, status)

    with local.PracticeServer(("127.0.0.1", 0), Handler) as server:
        ready.send(server.server_port)
        server.serve_forever()


@contextmanager
def service(path, crash_after_payment=False):
    ctx = multiprocessing.get_context("spawn")
    parent, child = ctx.Pipe()
    process = ctx.Process(target=serve, args=(path, child, crash_after_payment))
    process.start()
    child.close()
    try:
        if not parent.poll(10):
            raise TimeoutError("Practice server did not start")
        url = f"http://127.0.0.1:{parent.recv()}"

        def post(endpoint, body):
            req = Request(
                url + "/" + endpoint,
                json.dumps(body).encode(),
                {"Content-Type": "application/json"},
            )
            with urlopen(req, timeout=10) as response:
                return json.load(response)

        yield post, process, parent
    finally:
        if process.is_alive():
            process.kill()
        process.join(5)
        parent.close()
        process.close()


class Recovery(unittest.TestCase):
    def test_abrupt_restart_and_lost_payment_reply(self):
        from concurrent.futures import ThreadPoolExecutor

        players = tuple(f"0x{i:040x}" for i in range(1, 7))
        match = completed("crash", players, honest=False)
        match.send(players[3], "challenge")
        commands = [{"actor": p, "command": c} for p, c in match.commands]
        query = {"game": "crash"}
        payment = {
            "actor": players[4],
            "command": {"action": "settle", "game": "crash"},
        }
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "journal.sqlite3"
            with service(path) as (post, _, _):
                for command in commands[:20]:
                    post("play", command)
                before = post("inspect", query)
                self.assertEqual(before["phase"], "night")
                self.assertEqual(len(before["moves"]), 2)
            with service(path, True) as (post, worker, control):
                after = post("inspect", query)
                self.assertEqual(
                    {k: v for k, v in after.items() if k != "now"},
                    {k: v for k, v in before.items() if k != "now"},
                )
                with self.assertRaises(HTTPError) as error:
                    post("play", commands[19])
                self.assertEqual(error.exception.code, 400)
                for command in commands[20:]:
                    post("play", command)
                closed = post("inspect", query)
                self.assertEqual(closed["challenges"], [players[3]])
                self.assertEqual(closed["result"]["penalties"], {players[0]: 2500})
                with ThreadPoolExecutor(max_workers=1) as pool:
                    response = pool.submit(post, "play", payment)
                    self.assertTrue(control.poll(5))
                    self.assertEqual(control.recv(), "committed")
                    worker.kill()
                    worker.join(5)
                    with self.assertRaises((RemoteDisconnected, ConnectionResetError)):
                        response.result(timeout=5)
            with service(path) as (post, _, _):
                self.assertTrue(post("inspect", query)["settled"])
                lobby = post("inspect", {"game": ""})
                self.assertEqual(lobby["games"], [])
                expected = {
                    p: local.INITIAL - 2500 + closed["result"]["payouts"][p]
                    for p in players
                }
                self.assertEqual(lobby["balances"], {**expected, "deployer": 600})
                with self.assertRaises(HTTPError) as error:
                    post("play", payment)
                self.assertEqual(error.exception.code, 400)
                self.assertEqual(
                    post("inspect", {"game": ""})["balances"], lobby["balances"]
                )


if __name__ == "__main__":
    unittest.main()
