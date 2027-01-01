"""Credit a newly closed room once, before emitting its settlement notice."""

from infrastructure.tokens.assets import UNIT

from .rewards import payouts
from .rules import Phase


def settle(g, assets, balances, action, value, index, block, now):
    if g.result and g.phase != Phase.CLOSED:
        g.result.update(index=index, block=block, time=now, payouts=payouts(g))
        g.transition(Phase.CLOSED, now)
        if action == "audit":
            g.result["evidence"] = value
        if assets:
            # Provisional in the rollup. Only a finalized proof can move L1 funds.
            for recipient, amount in g.result["payouts"].items():
                if recipient == "deployer":
                    assets.profit += amount * UNIT
                    continue
                balances[recipient] = balances.get(recipient, 0) + amount
            g.result["credited"] = True
