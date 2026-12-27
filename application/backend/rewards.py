"""Stake limits, host fees, winnings and full forfeitures in whole CTSI."""

from infrastructure.validation import require

INITIAL = 100_000


def validate_stake(stake, fee):
    require(type(stake) is int and type(fee) is int)
    if stake == 0:
        require(fee == 0)
        return
    # The honest moderator earns the smallest bonus, 12% of a seat.
    require(0 < fee and 2500 <= stake <= INITIAL // 5 and stake % 100 == 0)
    require(stake * 12 >= 300 * fee, "Stake cannot cover the fee reserve")


def payouts(g):
    stake = g.stake
    amounts = {p: g.locked(p) for p in g.keys}
    mod = g.moderator
    if not stake or len(g.keys) < g.capacity:
        return amounts
    # All percentages use the gross buy-in. Six equal deposits fund 576%
    # in seat returns and 24% in host fees. Keep legacy practice excess intact.
    fee = stake * 4 // 100
    amounts["deployer"] = fee * 6
    for p in g.keys:
        amounts[p] -= fee
    if g.result["status"] == "verified":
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
            share, extra = divmod(pool, len(recipients))
            for i, p in enumerate(recipients):
                amounts[p] += share + (i < extra)
    require(
        sum(amounts.values()) == sum(g.locked(p) for p in g.keys),
        "Unbalanced settlement",
    )
    return amounts
