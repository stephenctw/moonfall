"""Play an encrypted fixture through the guest, then independently replay its result."""

import argparse
import json
from dataclasses import asdict
from pathlib import Path

from infrastructure.cartesi.verify_match import check
from tests.backend.pack_scenario import PaidPackScenario
from tests.backend.scenario import MatchCase


def simulate(mode, stake):
    match = PaidPackScenario() if mode == "pack" else MatchCase()
    match.stake = stake
    match.setUp()
    if mode == "pack":
        match.finish_wolf_win()
    else:
        moderator, wolf, victim, alternate, _, _ = match.players
        if mode == "timeout":
            match.submit(victim, "timeout", now=match.game.deadline)
            match.submit(
                moderator,
                "audit",
                match.key(moderator),
                now=match.game.history[-1]["time"],
            )
        else:
            match.night(victim, alternate if mode == "dishonest" else victim)
            match.vote(wolf)
            match.audit()
    raw = json.dumps(asdict(match.game), separators=(",", ":")).encode()
    return raw, check(raw)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "mode",
        choices=("village", "dishonest", "timeout", "pack"),
        nargs="?",
        default="village",
    )
    parser.add_argument(
        "--stake", type=int, choices=(0, 2500, 5000, 10000), default=2500
    )
    parser.add_argument(
        "--save", type=Path, help="New file for the synthetic transcript"
    )
    args = parser.parse_args()
    raw, report = simulate(args.mode, args.stake)
    game = json.loads(raw)
    seats = list(game["keys"])
    for event in game["history"]:
        actor = event["actor"]
        name = f"seat {seats.index(actor) + 1}" if actor in seats else "timer"
        print(f"Turn {event['turn']:>2}  {name:>8}  {event['action']}")
    print(
        "Replay agrees ·",
        report["status"],
        "·",
        report["winner"] or "no verified winner",
    )
    for item in report["violations"]:
        print("Violation ·", item["reason"])
    for i, seat in enumerate(seats, 1):
        paid = report["payouts"][seat]
        print(f"Seat {i} · {paid} returned · {paid - args.stake:+} net")
    print("Host ·", report["payouts"].get("deployer", 0), "practice credits")
    if args.save:
        with args.save.open("xb") as f:
            f.write(raw)
        print("Saved", args.save, "· SHA-256", report["sha256"])


if __name__ == "__main__":
    main()
