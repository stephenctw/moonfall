"""Run browser scenarios with fresh practice balances and a temporary chat relay."""

import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from infrastructure import practice as local
from infrastructure.practice import Handler, PracticeServer


def run(record=False):
    port = int(os.environ.get("MOONFALL_TEST_PORT", "15173"))
    env = dict(os.environ, MOONFALL_TEST_PORT=str(port))
    with (
        PracticeServer(("127.0.0.1", port), Handler) as server,
        subprocess.Popen(
            ["node", "infrastructure/networking/relay.mjs"], env=env
        ) as relay,
    ):
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            script = "scripts/record.mjs" if record else "tests/frontend/browser.mjs"
            subprocess.run(["node", script], check=True, env=env)
            if relay.poll() is not None:
                raise RuntimeError("Practice relay exited during the tests")
        finally:
            server.shutdown()
            thread.join()
            relay.terminate()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="moonfall-browser-") as directory:
        local.root = Path(directory)
        subprocess.run(
            [
                "npm",
                "run",
                "build",
                "--",
                "--outDir",
                directory,
            ],
            check=True,
        )
        # Keep elapsed turns independent of host clock corrections. Production
        # deadlines still use block timestamps, and practice uses wall time.
        epoch = time.time() - time.monotonic()
        local.practice_time = lambda: int(epoch + time.monotonic())
        record = sys.argv[1:] == ["--record"]
        if record:
            from tests.backend.transcript import completed

            seats = tuple(f"0x{i:040x}" for i in range(1, 7))
            match = completed("moonrise", seats, honest=False)
            local.state.games[match.room] = match.game
        run(record)
