"""Sustained interleaved encrypted games in a disposable in-memory guest."""

import argparse
import json
import time
from dataclasses import asdict
from random import Random
from resource import RUSAGE_SELF, getrusage

from application.backend.registry import Registry
from infrastructure.tokens.assets import UNIT, config
from tests.backend.transcript import completed


def run(seconds, rooms):
    rng = Random(37)
    state = Registry(config())
    players = tuple(f"0x{i:040x}" for i in range(1, 7))
    started = time.monotonic()
    report_at = started + 30
    count = inputs = 0
    while True:
        # Reuse the same accounts across every active room, funding only this batch.
        for p in players:
            state.balances[p] = state.balances.get(p, 0) + rooms * 2500
        state.assets.deposited += rooms * 15000 * UNIT
        batch = [
            completed(
                f"load-{i}",
                tuple(rng.sample(players, len(players))),
                honest=rng.choice((True, False)),
                rng=rng,
            )
            for i in range(count, count + rooms)
        ]
        for step, commands in enumerate(zip(*(m.commands for m in batch), strict=True)):
            for actor, cmd in commands:
                inputs += 1
                state.advance(actor, cmd, count + step + 1, inputs)
            if step == 17:
                view = state.inspect(
                    "?" + json.dumps({"who": players[1], "mine": True})
                )
                assert view["total"] == rooms and view["locked"] == 2500 * rooms
                assert len(view["turns"]) == min(rooms, 20)
                assert state.inspect("@accounting")["difference"] == "0"
        for match in batch:
            game = state.games[match.room]
            assert game.result["payouts"] == match.game.result["payouts"]
            assert game.result["status"] == match.game.result["status"]
            replay = json.dumps(asdict(game), separators=(",", ":"))
            state.release(match.room, inputs, replay)
            inputs += 1
            state.advance(
                match.players[2],
                dict(match.command("challenge"), replay=replay),
                count + step + 2,
                inputs,
            )
            assert state.settled[match.room]["challenges"] == [match.players[2]]
        count += rooms
        totals = state.inspect("@accounting")
        assert totals["difference"] == "0" and totals["locked"] == "0"
        assert int(totals["profit"]) == count * 600 * UNIT
        assert len(state.settled) == count and not state.games and not state.sessions
        now = time.monotonic()
        if now >= report_at or now - started >= seconds:
            print(
                json.dumps(
                    {
                        "seconds": round(now - started, 2),
                        "games": count,
                        "inputs": inputs,
                        "inputs_per_second": round(inputs / (now - started), 2),
                        "peak_rss": getrusage(RUSAGE_SELF).ru_maxrss,
                        "active": len(state.games),
                        "receipts": len(state.settled),
                        "difference": totals["difference"],
                    }
                ),
                flush=True,
            )
            report_at = now + 30
        if now - started >= seconds:
            return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=int, default=300)
    parser.add_argument("--rooms", type=int, default=24)
    args = parser.parse_args()
    if args.seconds < 1 or not 1 <= args.rooms <= 256 or not __debug__:
        parser.error("Use positive seconds, 1–256 rooms and Python assertions enabled")
    run(args.seconds, args.rooms)
