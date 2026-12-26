"""Disposable practice matches. Never use the host's registry or token balances."""

from application.backend.registry import Registry
from infrastructure.validation import require


def simulate(inputs):
    require(isinstance(inputs, list) and 1 <= len(inputs) <= 80)
    state = Registry()
    outputs = []
    for index, item in enumerate(inputs):
        require(isinstance(item, dict) and isinstance(item.get("command"), dict))
        command = item["command"]
        if not index:
            room = command["game"]
        require(command["game"] == room and command["action"] != "settle")
        # One second per input. Waiting for a human never consumes the clock.
        outputs.append(state.advance(item["actor"], command, index + 1, index))
    return {"game": state.inspect(room), "outputs": outputs}
