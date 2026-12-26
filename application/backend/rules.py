"""Edit turn windows and revotes here. Time comes from accepted inputs."""

import json
from enum import StrEnum, auto
from pathlib import Path

MAX_REVOTES = 3


class Phase(StrEnum):
    LOBBY = auto()
    DRAW = auto()
    DEAL = auto()
    CONFIRM = auto()
    NIGHT = auto()
    RESOLVE = auto()
    VOTE = auto()
    CHECK = auto()
    AUDIT = auto()
    CLOSED = auto()


# All times are seconds on the input clock. Concurrent actors get the same
# window, regardless of submission order.
ROUND_SECONDS = 600
GRACE = 30
MIN_BALLOT_SECONDS = 90
ACTION_SECONDS = {
    Phase.LOBBY: 1800,
    Phase.DRAW: 120,
    Phase.DEAL: 120,
    Phase.CONFIRM: 120,
    Phase.NIGHT: 120,
    Phase.RESOLVE: 120,
    Phase.VOTE: 180,
    Phase.CHECK: 120,
    Phase.AUDIT: 300,
}


# Shared with the browser. The guest enforces this list on every delegated input.
SESSION_ACTIONS = frozenset(
    json.loads((Path(__file__).parents[1] / "session-actions.json").read_text())
)


def winning_side(alive, roles):
    """Only the final verifier can evaluate the actual surviving factions."""
    wolves = sum(roles[p] == "W" for p in alive)
    if not wolves:
        return "village"
    return "wolf" if wolves >= len(alive) - wolves else ""
