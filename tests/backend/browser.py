"""Run browser scenarios with fresh practice balances and a temporary chat relay."""

import os
import subprocess
import tempfile
import threading
from pathlib import Path

from infrastructure import practice as local
from infrastructure.practice import Handler, PracticeServer


def run():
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
            subprocess.run(["node", "tests/frontend/browser.mjs"], check=True, env=env)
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
        run()
