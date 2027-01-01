"""Stake limits, host fees, winnings and full forfeitures in whole CTSI."""

import json
from pathlib import Path

from infrastructure.validation import require

from .rules import PACK_SEATS

INITIAL = 100_000


ECONOMY = json.loads(Path(__file__).with_name("economy.json").read_text())
VERSIONS = ECONOMY["versions"]
FEE_FACTOR = 100 * ECONOMY["safetyFactor"]
PACK_MARGIN = ECONOMY["pack"]["bonusPercent"]
CLASSIC_MARGIN = ECONOMY["classic"]["bonusPercent"]


def validate_stake(stake, fee, capacity=6):
    require(type(stake) is int and type(fee) is int)
    if stake == 0:
        require(fee == 0)
        return
    margin = PACK_MARGIN if capacity == PACK_SEATS else CLASSIC_MARGIN
    require(
        0 < fee
        and ECONOMY["minimum"] <= stake <= ECONOMY["maximum"]
        and stake % ECONOMY["step"] == 0
    )
    require(stake * margin >= FEE_FACTOR * fee, "Stake cannot cover the fee reserve")


def distribute(amounts, recipients, pool):
    """Split whole credits in registration order, including every remainder."""
    share, extra = divmod(pool, len(recipients))
    for i, actor in enumerate(recipients):
        amounts[actor] += share + (i < extra)


def verified_returns(g, amounts, fee):
    """Pay a fixed bonus and return the balance to the losing faction.

    Every normal return must be below the smallest share after a single
    forfeiture. Otherwise a group excluding that seat can gain by aborting.
    """
    pack = g.capacity == PACK_SEATS
    bonus = PACK_MARGIN if pack else CLASSIC_MARGIN
    pot = (g.stake - fee) * g.capacity
    reward = g.stake * (100 + bonus) // 100
    require(reward < pot // (g.capacity - 1), "Unsafe forfeiture incentive")
    roles = g.result["roles"]
    require(isinstance(roles, dict) and set(roles) == set(g.seats), "Invalid roles")
    require(g.result["winner"] in ("wolf", "village"))
    wolf_win = g.result["winner"] == "wolf"
    winners = [p for p in g.seats if (roles[p] == "W") == wolf_win]
    wolves = 2 if pack else 1
    require(len(winners) == (wolves if wolf_win else len(g.seats) - wolves))
    losers = [p for p in g.seats if p not in winners]
    # Preserve excess collateral from pre-draw Classic practice journals.
    amounts[g.moderator] = reward + g.locked(g.moderator) - g.stake
    for p in g.seats:
        amounts[p] = reward if p in winners else 0
    distribute(amounts, losers, pot - (1 + len(winners)) * reward)


def payouts(g):
    stake = g.stake
    amounts = {p: g.locked(p) for p in g.keys}
    if not stake or len(g.keys) < g.capacity:
        return amounts
    fee = stake * ECONOMY["hostPercent"] // 100
    amounts["deployer"] = fee * g.capacity
    for p in g.keys:
        amounts[p] -= fee
    if g.result["status"] == "verified":
        verified_returns(g, amounts, fee)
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
