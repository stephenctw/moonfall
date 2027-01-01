"""Refresh numeric documentation from the same code used by the rollup."""

import argparse
from pathlib import Path

from application.backend.game import Game
from application.backend.rewards import ECONOMY, payouts


def examples(capacity, stake=ECONOMY["minimum"]):
    game = Game("guide", "moderator", stake, capacity=capacity)
    deck = "WVVVV" if capacity == 6 else "WWSCHVVV"
    roles = {str(i): role for i, role in enumerate(deck)}
    game.keys = dict.fromkeys([game.moderator, *roles])
    game.draw_commits = dict.fromkeys(game.keys)

    def returns(side):
        game.result = {"status": "verified", "winner": side, "roles": roles}
        return payouts(game)

    village, wolf = returns("village"), returns("wolf")
    if village["3"] != wolf["0"] or village[game.moderator] != wolf[game.moderator]:
        raise ValueError("Split the guide rows by winning faction")
    game.result = {"status": "incomplete", "penalties": {game.moderator: stake}}
    return [
        stake * capacity,
        village["deployer"],
        village[game.moderator],
        village["3"],
        wolf["3"],
        village["0"],
        payouts(game)["0"],
    ]


def update(path, prefix, rows, check):
    path = Path(path)
    source = path.read_text()
    start = source.index(prefix)
    end = source.index("\n\n", start)
    updated = source[:start] + "\n".join(rows) + source[end:]
    if updated != source:
        if check:
            raise SystemExit(f"Stale payouts in {path}. Run ./start docs")
        path.write_text(updated)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    stake = ECONOMY["minimum"]
    classic, pack = examples(6), examples(9)
    labels = [
        "Total deposits",
        "Host fee for the room",
        "Moderator",
        "Each winning player",
        "Each losing villager or village special role",
        "Each losing wolf",
        "Each other seat if the moderator alone forfeits",
    ]
    rows = [
        f"| Return at {stake:,} CTSI per seat | Classic | Pack |",
        "| --- | ---: | ---: |",
    ]
    rows.extend(
        f"| {label} | {a:,} | {b:,} |"
        for label, a, b in zip(labels, classic, pack, strict=True)
    )
    update("docs/manual.md", "| Return at ", rows, args.check)
    rows = [
        f"| Result with nine stakes of {stake:,} CTSI | Return before gas | Net before gas |",
        "| --- | ---: | ---: |",
    ]
    for i in (1, 2, 3, 4, 5, 6):
        value = pack[i]
        net = value if i == 1 else value - stake
        rows.append(f"| {labels[i]} | {value:,} | {net:+,} |")
    update("docs/pack.md", "| Result with nine stakes ", rows, args.check)


if __name__ == "__main__":
    main()
