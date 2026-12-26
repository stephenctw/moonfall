"""Run browser scenarios with fresh practice balances and a temporary chat relay."""

import subprocess
import threading

from backend.local import Handler, PracticeServer


def run():
    with (
        PracticeServer(("127.0.0.1", 5173), Handler) as server,
        subprocess.Popen(["node", "frontend/relay.mjs"]) as relay,
    ):
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            subprocess.run(["node", "frontend/test.mjs"], check=True)
            if relay.poll() is not None:
                raise RuntimeError("Practice relay exited during the tests")
        finally:
            server.shutdown()
            thread.join()
            relay.terminate()


if __name__ == "__main__":
    run()
