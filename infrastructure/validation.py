"""Input validation shared by game commands and token accounting."""

import re


def require(ok, reason="Invalid command"):
    if not ok:
        raise ValueError(reason)


def binary(value, size):
    require(
        isinstance(value, str) and re.fullmatch(f"[0-9a-f]{{{size * 2}}}", value),
        "Invalid encoding",
    )
    return bytes.fromhex(value)
