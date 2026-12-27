"""Cartesi guest HTTP API. Only accept identities supplied by the input box."""

import json
import os
from dataclasses import asdict
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from application.backend.registry import Registry
from infrastructure.tokens.assets import config
from infrastructure.validation import require

# A long Pack transcript can exceed 64 KiB. Only archived challenges can
# exceed the normal command limit. Registry authenticates the exact notice.
MAX_INPUT_BYTES = 256 * 1024


def process(registry, request):
    data = request["data"]
    encoded = data["payload"]
    require(encoded.startswith("0x") and len(encoded) <= 2 + 2 * MAX_INPUT_BYTES)
    raw = bytes.fromhex(encoded[2:])
    if request["request_type"] == "inspect_state":
        require(len(raw) <= 4096)
        return "report", registry.inspect(raw.decode())
    require(request["request_type"] == "advance_state")
    meta = data["metadata"]
    sender = meta["msg_sender"].lower()
    index = int(meta["input_index"])
    if registry.assets:
        settings = registry.assets.settings
        require(int(meta["chain_id"]) == settings["chain"])
        if sender == settings["portal"]:
            # The Portal already transferred the funds on L1. Its authenticated
            # 72-byte prefix is followed by arbitrary execution-layer data.
            return "notice", registry.assets.deposit(
                registry.balances, sender, raw[:72], index
            )
    cmd = json.loads(raw)
    if len(raw) > 4096:
        require(
            isinstance(cmd, dict)
            and cmd.get("action") == "challenge"
            and cmd.get("game") in registry.settled
        )
    if (
        registry.assets
        and isinstance(cmd, dict)
        and cmd.get("action") in ("withdraw", "withdraw_profit")
    ):
        return "voucher", registry.assets.withdraw(
            registry.balances, sender, cmd, index
        )
    return "notice", registry.advance(
        sender,
        cmd,
        int(
            meta["block_timestamp"] if "block_timestamp" in meta else meta["timestamp"]
        ),
        int(meta["input_index"]),
        int(meta["block_number"]),
    )


def post(path, data):
    req = Request(
        os.environ["ROLLUP_HTTP_SERVER_URL"] + "/" + path,
        json.dumps(data).encode(),
        {"Content-Type": "application/json"},
    )
    with urlopen(req) as response:
        return response.read()


def main():
    state = Registry(config())
    status = "accept"
    while True:
        raw = post("finish", {"status": status})
        if not raw:
            continue
        try:
            request = json.loads(raw)
            endpoint, output = process(state, request)
            status = "accept"
        except (ValueError, TypeError, KeyError, RecursionError, OverflowError):
            endpoint, output, status = (
                "report",
                {"error": "Invalid game input"},
                "reject",
            )
        if endpoint == "voucher":
            owner = request["data"]["metadata"]["msg_sender"].lower()
            records = state.assets.withdrawals[owner]
            try:
                response = json.loads(post("voucher", output))
            except HTTPError as e:
                if e.code != 400:
                    raise
                # The server explicitly rejected the output. Restore the debit.
                state.assets.rollback(state.balances, owner)
                status = "reject"
                continue
            records[-1]["output"] = response["index"]
            continue
        emit(state, endpoint, output)


def emit(state, endpoint, output):
    room = output.get("game") if endpoint == "notice" else None
    game = state.games.get(room)
    archive = game and game.result.get("credited")
    if archive:
        # The node retains the replay outside the live machine. Preserve the
        # registration order, including in the bytes authenticated on challenge.
        output["replay"] = json.dumps(asdict(game), separators=(",", ":"))
    response = post(
        endpoint,
        {"payload": "0x" + json.dumps(output, separators=(",", ":")).encode().hex()},
    )
    if archive:
        state.release(room, json.loads(response)["index"], output["replay"])


if __name__ == "__main__":
    main()
