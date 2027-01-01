"""Recompute a Moonfall result from a settlement transcript without a wallet."""

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from urllib.request import Request, urlopen

from application.backend.game import Game
from application.backend.replay import verify, verify_timeout
from application.backend.rewards import VERSIONS, distribute, payouts, validate_stake
from infrastructure.validation import require

LIMIT = 4 * 1024 * 1024


def fetch(base, path, data, kind):
    request = Request(
        base.rstrip("/") + path, data=data.encode(), headers={"Content-Type": kind}
    )
    with urlopen(request, timeout=15) as response:
        raw = response.read(LIMIT + 1)
    require(len(raw) <= LIMIT, "Oversized response")
    return json.loads(raw)


def download(room, app, base):
    require(re.fullmatch("0x[0-9a-fA-F]{40}", app), "Provide --app or VITE_APP")
    require(re.fullmatch("[a-z0-9-]{1,32}", room), "Invalid room ID")
    reply = fetch(base, "/inspect/" + app, room, "application/octet-stream")
    receipt = json.loads(bytes.fromhex(reply["reports"][0]["payload"][2:]))
    require(receipt.get("settled") and receipt["id"] == room, "Room not settled")
    params = {"application": app, "output_index": hex(receipt["output"])}
    output = fetch(
        base,
        "/rpc",
        json.dumps(
            {"jsonrpc": "2.0", "id": 1, "method": "cartesi_getOutput", "params": params}
        ),
        "application/json",
    )["result"]["data"]
    notice = output["decoded_data"]
    require(
        notice["type"] == "Notice" and int(output["index"], 16) == receipt["output"],
        "Incorrect notice",
    )
    payload = json.loads(bytes.fromhex(notice["payload"][2:]))
    raw = payload["replay"].encode()
    require(
        payload["game"] == room
        and hashlib.sha256(raw).hexdigest() == receipt["digest"],
        "Settlement digest mismatch",
    )
    require(payload["result"] == json.loads(raw)["result"], "Notice result mismatch")
    return raw


def original_returns(game):
    """Offline only. Pre-rebalance verified games used a different split."""
    if not game.stake or game.result["status"] != "verified":
        return payouts(game)
    stake = game.stake
    pack = game.capacity == 9
    amounts = dict.fromkeys(game.keys, 0)
    amounts["deployer"] = stake * game.capacity * 4 // 100
    amounts[game.moderator] = game.locked(game.moderator) + stake * 12 // 100
    wolf_win = game.result["winner"] == "wolf"
    roles = game.result["roles"]
    if pack:
        winners = [p for p in game.seats if (roles[p] == "W") == wolf_win]
        distribute(amounts, winners, stake * 752 // 100)
    else:
        for p in game.seats:
            wolf = roles[p] == "W"
            rate = (176 if wolf else 72) if wolf_win else (0 if wolf else 116)
            amounts[p] = stake * rate // 100
    return amounts


def check(raw, room=None, *, legacy_economy=False):
    require(len(raw) <= LIMIT, "Oversized transcript")
    data = json.loads(raw)
    require(isinstance(data, dict), "Invalid game")
    if "versions" in data:
        versions = data["versions"]
        require(
            not legacy_economy
            and versions == VERSIONS
            and all(type(v) is int for v in versions.values()),
            "Unsupported replay versions or incompatible legacy override",
        )
    game = Game(**data)
    require(
        game.phase == "closed" and (room is None or game.id == room),
        "Unexpected room or phase",
    )
    require(
        game.capacity in (6, 9) and game.discussion in (0, 15, 30, 60),
        "Invalid room terms",
    )
    validate_stake(game.stake, game.fee, 6 if legacy_economy else game.capacity)
    if game.roster:
        require(
            len(set(game.roster)) == len(game.roster) == game.capacity
            and game.roster[0] == next(iter(game.keys))
            and set(game.keys) <= set(game.roster),
            "Invalid roster",
        )
    result = game.result
    report = (
        verify(game, result["evidence"])
        if "evidence" in result
        else verify_timeout(game)
    )
    require(
        {
            k: v
            for k, v in result.items()
            if k
            not in (
                "index",
                "block",
                "time",
                "credited",
                "settled",
                "evidence",
                "payouts",
            )
        }
        == report,
        "Verdict mismatch",
    )
    game.result = report
    expected = original_returns(game) if legacy_economy else payouts(game)
    require(result["payouts"] == expected, "Payout mismatch")
    return {
        "versions": {
            **VERSIONS,
            "economy": 1 if legacy_economy else VERSIONS["economy"],
        },
        "room": game.id,
        "events": len(game.history),
        "status": report["status"],
        "winner": report.get("winner"),
        "violations": report.get("violations", []),
        "payouts": result["payouts"],
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("match", help="Room ID or downloaded .json file")
    parser.add_argument("--app", default=os.getenv("VITE_APP", ""))
    parser.add_argument(
        "--node", default=os.getenv("VITE_NODE_URL", "http://127.0.0.1:6751")
    )
    parser.add_argument(
        "--legacy-economy",
        action="store_true",
        help="Check an unversioned pre-rebalance archive",
    )
    parser.add_argument("--save", type=Path)
    parser.add_argument(
        "--digest", help="Expected SHA-256 from an independently trusted settlement"
    )
    args = parser.parse_args()
    try:
        if args.match == "-":
            room = None
            raw = sys.stdin.buffer.read(LIMIT + 1)
        elif args.match.endswith(".json"):
            room = None
            with open(args.match, "rb") as f:
                raw = f.read(LIMIT + 1)
        else:
            room = args.match
            if (
                not args.app
                and args.node == "http://127.0.0.1:6751"
                and Path(".moonfall/devnet.log").exists()
            ):
                log = re.sub(
                    r"\x1b\[[0-9;?]*[A-Za-z]",
                    "",
                    Path(".moonfall/devnet.log").read_text(errors="replace"),
                )
                found = re.findall(
                    r"moonfall contract deployed at (0x[0-9a-fA-F]{40})", log
                )
                if found:
                    args.app = found[-1]
            raw = download(room, args.app, args.node)
        summary = check(raw, room, legacy_economy=args.legacy_economy)
        require(
            not args.digest or summary["sha256"] == args.digest, "Unexpected digest"
        )
        if args.save:
            with args.save.open("xb") as f:
                f.write(raw)
        print(json.dumps(summary, indent=2))
        if args.match == "-":
            return
        print("Replay and payouts agree. This check does not establish L1 finality.")
    except (
        ValueError,
        TypeError,
        KeyError,
        IndexError,
        OSError,
        StopIteration,
        AttributeError,
        OverflowError,
        RecursionError,
    ) as error:
        parser.exit(1, f"Verification failed: {error}\n")


if __name__ == "__main__":
    main()
