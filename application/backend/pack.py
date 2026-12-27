"""Rules for the optional nine-seat, zero-stake table."""

from hashlib import sha256

from .crypto import decrypt


def assignment(game, secret):
    fields = ["moonfall-pack-v1", game.id, secret]
    for p in game.seats:
        fields.extend((p, game.keys[p]))
    pool = game.seats
    roles = {}
    for i, role in enumerate("WWSCHVVV"):
        digest = sha256(":".join([*fields, str(i)]).encode()).digest()
        roles[pool.pop(int.from_bytes(digest, "big") % len(pool))] = role
    return roles


def outcome(game, roles, orders):
    """Wolves hunt independently. Rotate priority through registration order."""
    live = game.alive
    offset = (game.round - 1) % len(live)
    by_role = {roles[p]: p for p in live}
    prey = next(
        (
            orders[p]
            for p in live[offset:] + live[:offset]
            if roles[p] == "W" and p in orders
        ),
        None,
    )
    if not prey or prey == orders.get(by_role.get("C")):
        return []
    if roles[prey] == "H" and prey in orders:
        return [prey, orders[prey]]
    return [prey]


def check_dawn(game, roles, orders, value, key):
    if value["fallen"] != outcome(game, roles, orders):
        return "Wrong night casualties"
    for p in game.alive:
        expected = "-"
        if roles[p] == "S" and p in orders:
            expected = "W" if roles[orders[p]] == "W" else "V"
        actual = decrypt(
            key, game.keys[p], f"{game.id}:vision:{game.round}:{p}", value["visions"][p]
        )
        if actual != expected:
            return "Invalid Seer report"
