"""Loopback practice server. Demo addresses are deliberately switchable."""

import json
import sqlite3
import time
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

from .crypto import require
from .registry import INITIAL, Registry


class PracticeRegistry(Registry):
    """Replay accepted commands and their original clock after a local restart."""

    def __init__(self, path=":memory:"):
        super().__init__()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS inputs (actor TEXT, body TEXT, stamp INTEGER)"
        )
        for actor, body, stamp in self.db.execute(
            "SELECT * FROM inputs ORDER BY rowid"
        ):
            self.apply(actor, json.loads(body), stamp)

    def apply(self, actor, cmd, now):
        if cmd["action"] != "settle":
            return super().advance(actor, cmd, now)
        game = self.games[cmd["game"]]
        require(game.result and not game.result.get("settled"))
        for p, amount in game.result["payouts"].items():
            self.balances[p] = (
                self.balances.get(p, 0 if p == "deployer" else INITIAL) + amount
            )
        game.result["settled"] = True
        return game.result

    def advance(self, actor, cmd, now):
        with self.db:
            self.db.execute(
                "INSERT INTO inputs VALUES (?,?,?)", (actor, json.dumps(cmd), now)
            )
            return self.apply(actor, cmd, now)


state = PracticeRegistry()
root = Path(__file__).resolve().parents[1] / "frontend" / "dist"


class PracticeServer(HTTPServer):
    def service_actions(self):
        now = int(time.time())
        for game in state.games.values():
            if game.deadline and now >= game.deadline:
                state.advance(
                    "0x" + "0" * 40,
                    {
                        "version": 1,
                        "game": game.id,
                        "turn": game.turn,
                        "action": "timeout",
                    },
                    now,
                )


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(root))

    def log_message(self, *args):
        pass

    def reply(self, value, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(json.dumps(value).encode())

    def do_POST(self):
        try:
            require(self.headers.get("Content-Type") == "application/json")
            require(self.headers.get("Host") in {"localhost:5173", "127.0.0.1:5173"})
            n = int(self.headers["Content-Length"])
            require(0 < n <= 8192)
            body = json.loads(self.rfile.read(n))
            if self.path == "/inspect":
                return self.reply(
                    {**state.inspect(body["game"]), "now": int(time.time())}
                )
            actor, cmd = body["actor"], body["command"]
            require(
                self.path == "/play" and actor in [f"0x{i:040x}" for i in range(1, 7)]
            )
            self.reply(state.advance(actor, cmd, int(time.time())))
        except (ValueError, KeyError, TypeError, RecursionError) as e:
            self.reply({"error": str(e)}, 400)


if __name__ == "__main__":
    state.db.close()
    state = PracticeRegistry(".moonfall.sqlite3")
    print("Open http://127.0.0.1:5173  •  Local practice, Ctrl+C to stop", flush=True)
    with PracticeServer(("127.0.0.1", 5173), Handler) as server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
