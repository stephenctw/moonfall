"""Bounded public views for clients and the timeout keeper."""

import re
from heapq import nsmallest
from itertools import islice

from infrastructure.tokens.assets import UNIT
from infrastructure.validation import require

PAGE_SIZE = 20


def summary(game):
    return {
        "id": game.id,
        "phase": game.phase,
        "capacity": game.capacity,
        "vote_opens": game.vote_opens,
        "turn": game.turn,
        "deadline": game.deadline,
        "pending": game.pending,
        "players": list(game.keys),
        "stake": game.stake,
        "status": game.result.get("status"),
        "challenges": len(game.challenges),
    }


def lobby(state, query):
    who = query.get("who", "")
    require(isinstance(who, str) and (not who or re.fullmatch("0x[0-9a-f]{40}", who)))
    page, history = query.get("page", 0), query.get("history", 0)
    require(all(type(n) is int and 0 <= n < 2**31 for n in [page, history]))
    watch = query.get("watch", [])
    require(
        isinstance(watch, list)
        and len(watch) <= 64
        and all(isinstance(k, str) for k in watch)
    )
    games = state.games.values()
    if query.get("deadlines"):
        # No wallet scans or room histories for the keeper. Use a larger page
        # of compact rows so the response remains bounded.
        limit = 128
        rows = islice(games, page * limit, (page + 1) * limit)
        return {
            "pageSize": limit,
            "total": len(games),
            "assets": state.assets.settings if state.assets else None,
            "games": [
                {"id": g.id, "phase": g.phase, "turn": g.turn, "deadline": g.deadline}
                for g in rows
            ],
        }

    members = [g for g in games if who in g.keys] if who else []
    total = len(members) if query.get("mine") else len(games)
    listed = members if query.get("mine") else games
    page = min(page, max(0, (total - 1) // PAGE_SIZE))
    rooms = islice(listed, page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    assets = state.assets
    records = assets.withdrawals.get(who, []) if assets else []
    end = max(0, len(records) - history * PAGE_SIZE)
    balances = {who: state.balances.get(who, state.initial)} if who else {}
    # A devnet table shares a single bounded balance read across its wallets.
    wallets = query.get("wallets", [])
    require(
        isinstance(wallets, list)
        and len(wallets) <= 9
        and all(
            isinstance(p, str) and re.fullmatch("0x[0-9a-f]{40}", p) for p in wallets
        )
    )
    balances.update({p: state.balances.get(p, state.initial) for p in wallets})
    if not assets:
        balances["deployer"] = state.balances.get("deployer", 0)
    return {
        "initial": state.initial,
        "balances": balances,
        "assets": assets.settings if assets else None,
        "profit": str(assets.profit)
        if assets and who == assets.settings["operator"]
        else "0",
        "dust": {p: str(assets.dust.get(p, 0)) for p in [who, *wallets]}
        if assets
        else {},
        "withdrawals": {who: records[max(0, end - PAGE_SIZE) : end][::-1]},
        "nonce": len(records),
        "locked": sum(g.locked(who) for g in members if not g.result),
        # Returning wallets need their rooms even when another seat is acting
        # and the room is beyond the currently visible lobby page.
        "resume": [
            {
                "id": g.id,
                "phase": g.phase,
                "deadline": g.deadline,
                "moderating": g.moderator == who,
            }
            for g in nsmallest(
                5,
                (g for g in members if not g.result),
                key=lambda g: (who not in g.pending, g.deadline),
            )
        ]
        if who and query.get("resume")
        else [],
        "turns": [
            summary(g)
            for g in nsmallest(
                PAGE_SIZE,
                (g for g in members if who in g.pending),
                key=lambda g: g.deadline,
            )
        ],
        "games": [summary(g) for g in rooms],
        "total": total,
        "page": page,
        "pageSize": PAGE_SIZE,
        "cleared": [k for k in watch if k in state.settled],
        "exists": query.get("room", "") in state.games
        or query.get("room", "") in state.settled,
    }


def accounting(state):
    assets = state.assets
    require(assets)
    locked = (
        sum(
            sum(game.locked(p) for p in game.keys)
            for game in state.games.values()
            if not game.result
        )
        * UNIT
    )
    available = sum(state.balances.values()) * UNIT + sum(assets.dust.values())
    issued = assets.issued
    return {
        key: str(amount)
        for key, amount in {
            "deposited": assets.deposited,
            "available": available,
            "locked": locked,
            "profit": assets.profit,
            "issued": issued,
            "difference": assets.deposited
            - available
            - locked
            - assets.profit
            - issued,
        }.items()
    }
