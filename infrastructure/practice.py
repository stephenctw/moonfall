"""Loopback practice server. Demo addresses are deliberately switchable."""

import json
import sqlite3
import time
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

from application.backend.registry import Registry
from application.backend.rewards import FEE_FACTOR, INITIAL, PACK_MARGIN
from application.backend.rules import PACK_SEATS
from infrastructure.cartesi.verify_match import check
from infrastructure.validation import require


class PracticeRegistry(Registry):
    """Replay accepted commands and their original clock after a local restart."""

    def __init__(self, path=":memory:"):
        super().__init__()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS inputs (actor TEXT, body TEXT, stamp INTEGER)"
        )
        self.db.execute("PRAGMA secure_delete = ON")
        self.db.execute("CREATE TABLE IF NOT EXISTS retired (id TEXT PRIMARY KEY)")
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS totals (actor TEXT PRIMARY KEY, net INTEGER)"
        )
        self.settled = {
            room: {} for (room,) in self.db.execute("SELECT id FROM retired")
        }
        for actor, net in self.db.execute("SELECT actor, net FROM totals"):
            self.balances[actor] = self.initial_balance(actor) + net
        # Older journals also contain completed games. Read first so pruning
        # during migration cannot skip interleaved commands from another room.
        rows = self.db.execute("SELECT * FROM inputs ORDER BY rowid").fetchall()
        self.legacy = False
        for actor, body, stamp in rows:
            cmd = json.loads(body)
            if cmd["game"] in self.settled and cmd["action"] == "challenge":
                continue  # Pre-compaction journals allowed challenges after payment.
            if cmd["action"] == "settle":
                self.settle(cmd["game"])
            else:
                # Old simulated Pack deposits used a larger gas estimate.
                # Normalize only the replayed practice setting, never signed inputs.
                if (
                    cmd["action"] == "create"
                    and cmd.get("capacity") == PACK_SEATS
                    and cmd.get("stake")
                ):
                    cmd["fee"] = min(
                        cmd.get("fee", 100), cmd["stake"] * PACK_MARGIN // FEE_FACTOR
                    )
                # Existing practice journals may predate signed join terms.
                if cmd["action"] == "join":
                    game = self.games[cmd["game"]]
                    cmd.update(stake=game.stake, fee=game.fee)
                self.legacy = cmd["action"] == "create" and isinstance(
                    cmd.get("value"), str
                )
                # Only the historical turns that actually published player keys
                # may replay the old action. New turns use moderator checks.
                if cmd["action"] == "reveal":
                    game = self.games[cmd["game"]]
                    game.legacy_reveals = game.turn
                super().advance(actor, cmd, stamp)
                if cmd["action"] == "create":
                    self.games[cmd["game"]].legacy_ties = (
                        cmd.get("ballot_rules", 1) == 1
                    )
                self.legacy = False

    def initial_moderator(self, actor):
        return actor if self.legacy else ""

    @staticmethod
    def initial_balance(actor):
        return 0 if actor == "deployer" else INITIAL

    def settle(self, room):
        require(room in self.games, "Room unavailable or already settled")
        game = self.games[room]
        require(game.result and not game.result.get("settled"))
        payouts = game.result["payouts"]
        # Save only the completed match's net change. Other rooms' stakes are
        # still represented by their own join inputs and replay exactly once.
        with self.db:
            self.db.execute("INSERT INTO retired VALUES (?)", (room,))
            for actor, amount in payouts.items():
                locked = game.locked(actor)
                self.db.execute(
                    "INSERT INTO totals VALUES (?, ?) ON CONFLICT(actor) "
                    "DO UPDATE SET net = net + excluded.net",
                    (actor, amount - locked),
                )
            self.db.execute(
                "DELETE FROM inputs WHERE json_extract(body, '$.game') = ?", (room,)
            )
        for actor, amount in payouts.items():
            self.balances[actor] = (
                self.balances.get(actor, self.initial_balance(actor)) + amount
            )
        self.release(room)
        return {"id": room, "settled": True}

    def advance(self, actor, cmd, now):
        if cmd["action"] == "settle":
            return self.settle(cmd["game"])
        if cmd["action"] == "create":
            cmd = {**cmd, "ballot_rules": 2}
        with self.db:
            self.db.execute(
                "INSERT INTO inputs VALUES (?,?,?)", (actor, json.dumps(cmd), now)
            )
            return super().advance(actor, cmd, now)


state = PracticeRegistry()
root = Path(__file__).resolve().parents[1] / "application" / "frontend" / "dist"


def practice_time():
    # Hosts can step their wall clock backwards. Never backdate an input
    # before accepted history, including after a journal restart.
    latest = max(
        (g.history[-1]["time"] for g in state.games.values() if g.history), default=0
    )
    return max(latest, int(time.time()))


class PracticeServer(HTTPServer):
    def service_actions(self):
        now = practice_time()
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
            port = self.server.server_port
            require(
                self.headers.get("Host") in {f"localhost:{port}", f"127.0.0.1:{port}"}
            )
            n = int(self.headers["Content-Length"])
            if self.path == "/verify-match":
                require(0 < n <= 4 * 1024 * 1024)
                require(self.headers.get("Origin") == "http://" + self.headers["Host"])
                try:
                    return self.reply(check(self.rfile.read(n)))
                except (
                    ValueError,
                    KeyError,
                    TypeError,
                    IndexError,
                    AttributeError,
                    StopIteration,
                    OverflowError,
                    RecursionError,
                ):
                    return self.reply({"error": "Replay rejected"}, 400)
            require(0 < n <= 8192)
            body = json.loads(self.rfile.read(n))
            if self.path == "/inspect":
                return self.reply(
                    {
                        **state.inspect(body.get("query", body["game"])),
                        "now": practice_time(),
                    }
                )
            actor, cmd = body["actor"], body["command"]
            require(
                self.path == "/play" and actor in [f"0x{i:040x}" for i in range(1, 10)]
            )
            self.reply(state.advance(actor, cmd, practice_time()))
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
