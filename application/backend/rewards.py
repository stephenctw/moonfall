"""Stake limits, host fees, winnings and full forfeitures in whole CTSI."""

import json
from pathlib import Path

from infrastructure.validation import require

from .rules import PACK_SEATS

INITIAL = 100_000


PACK = json.loads(Path(__file__).with_name("pack-economy.json").read_text())
PACK_HOST = PACK["hostPercent"]
PACK_MODERATOR = 100 + PACK["moderatorBonusPercent"]
PACK_POOL = PACK_SEATS * (100 - PACK_HOST) - PACK_MODERATOR
# Six village winners receive the smallest possible faction share.
PACK_MARGIN = min(PACK["moderatorBonusPercent"], PACK_POOL // 6 - 100)


def validate_stake(stake, fee, capacity=6):
    require(type(stake) is int and type(fee) is int)
    if stake == 0:
        require(fee == 0)
        return
    margin = PACK_MARGIN if capacity == PACK_SEATS else 12
    require(0 < fee and 2500 <= stake <= INITIAL // 5 and stake % 100 == 0)
    require(stake * margin >= 300 * fee, "Stake cannot cover the fee reserve")


def distribute(amounts, recipients, pool):
    """Split whole credits in registration order, including every remainder."""
    share, extra = divmod(pool, len(recipients))
    for i, actor in enumerate(recipients):
        amounts[actor] += share + (i < extra)


def pack_returns(g, amounts):
    roles = g.result["roles"]
    wolf_win = g.result["winner"] == "wolf"
    require(g.result["winner"] in ("wolf", "village"))
    winners = [p for p in g.seats if (roles[p] == "W") == wolf_win]
    require(len(winners) == (2 if wolf_win else 6))
    amounts[g.moderator] = g.stake * PACK_MODERATOR // 100
    for p in g.seats:
        amounts[p] = 0
    distribute(amounts, winners, g.stake * PACK_POOL // 100)


def payouts(g):
    stake = g.stake
    amounts = {p: g.locked(p) for p in g.keys}
    mod = g.moderator
    if not stake or len(g.keys) < g.capacity:
        return amounts
    pack = g.capacity == PACK_SEATS
    fee = stake * (PACK_HOST if pack else 4) // 100
    amounts["deployer"] = fee * g.capacity
    for p in g.keys:
        amounts[p] -= fee
    if g.result["status"] == "verified" and pack:
        pack_returns(g, amounts)
    elif g.result["status"] == "verified":
        # Keep legacy Classic moderator deposits and outcomes unchanged.
        amounts[mod] += stake * 16 // 100
        for p, role in g.result["roles"].items():
            if g.result["winner"] == "wolf":
                amounts[p] = stake * (176 if role == "W" else 72) // 100
            else:
                amounts[p] = stake * (0 if role == "W" else 116) // 100
    elif penalties := g.result.get("penalties"):
        recipients = [p for p in g.keys if p not in penalties]
        if recipients:
            pool = 0
            for p, amount in penalties.items():
                require(amount == g.locked(p), "Expected a full forfeiture")
                pool += amounts[p]
                amounts[p] = 0
            distribute(amounts, recipients, pool)
    require(
        sum(amounts.values()) == sum(g.locked(p) for p in g.keys),
        "Unbalanced settlement",
    )
    return amounts
