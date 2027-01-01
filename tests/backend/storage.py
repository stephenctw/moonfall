"""Measure retained settlement receipts in host Python, without simulating game execution."""

import argparse
import json
import time
import tracemalloc

from application.backend.game import Game
from application.backend.registry import Registry
from application.backend.rules import Phase
from infrastructure.tokens.assets import config


def run(count):
    state = Registry(config())
    started = time.monotonic()
    tracemalloc.start()
    try:
        for i in range(1, count + 1):
            room = f"retention-{i:022d}"
            game = Game(room, "", 0)
            game.phase = Phase.CLOSED
            game.result = {"credited": True, "payouts": {}, "status": "verified"}
            state.games[room] = game
            # Exercise the real cleanup path with distinct synthetic notice bytes.
            state.release(room, i, room)
            if i in (1000, 10000, 50000, 100000, count) or i % 100000 == 0:
                used, peak = tracemalloc.get_traced_memory()
                assert not state.games and len(state.settled) == i
                assert state.inspect("@statistics")["verified"] == i
                print(
                    json.dumps(
                        {
                            "receipts": i,
                            "retained_bytes": used,
                            "peak_bytes": peak,
                            "bytes_per_receipt": round(used / i, 1),
                            "seconds": round(time.monotonic() - started, 2),
                        }
                    ),
                    flush=True,
                )
    finally:
        tracemalloc.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=200000)
    args = parser.parse_args()
    if not 1 <= args.count <= 500000:
        parser.error("Choose 1 to 500000 receipts")
    run(args.count)
