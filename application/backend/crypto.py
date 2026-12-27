"""One ephemeral P-256 key pair per seat and game. No wallet secrets."""

import hashlib

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from infrastructure.validation import binary, require


def public(value):
    return ec.EllipticCurvePublicKey.from_encoded_point(
        ec.SECP256R1(), binary(value, 65)
    )


def private(value, expected):
    scalar = int.from_bytes(binary(value, 32), "big")
    require(
        0 < scalar < 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
    )
    key = ec.derive_private_key(scalar, ec.SECP256R1())
    require(
        key.public_key().public_numbers() == public(expected).public_numbers(),
        "Wrong game key",
    )
    return key


def decrypt(key, peer, context, box):
    shared = key.exchange(ec.ECDH(), public(peer))
    cipher = AESGCM(hashlib.sha256(shared).digest())
    data = binary(box, 29)
    try:
        return cipher.decrypt(data[:12], data[12:], context.encode()).decode("ascii")
    except (InvalidTag, UnicodeError):
        return "?"


def drawn_wolf(game, secret):
    # The moderator's public key commits to the secret before seats join.
    # Bind every later seat and its fresh public key in registration order.
    fields = ["moonfall-draw-v1", game.id, secret]
    for actor in game.seats:
        fields.extend([actor, game.keys[actor]])
    digest = hashlib.sha256(":".join(fields).encode()).digest()
    return game.seats[int.from_bytes(digest, "big") % len(game.seats)]


def draw_commitment(room, actor, seed):
    binary(seed, 32)
    return hashlib.sha256(
        f"moonfall-commit-v1:{room}:{actor}:{seed}".encode()
    ).hexdigest()


def drawn_moderator(room, keys, seeds):
    # Registration order is canonical even when openings arrive in a different order.
    require(len(keys) in (6, 9) and keys.keys() == seeds.keys())
    fields = ["moonfall-moderator-v1", room]
    for actor, key in keys.items():
        fields.extend([actor, key, seeds[actor]])
    digest = hashlib.sha256(":".join(fields).encode()).digest()
    return list(keys)[int.from_bytes(digest, "big") % len(keys)]


def drawn_leader(game, purpose):
    """Draw only from tied leaders, independent of vote and opening order."""
    fields = ["moonfall-tie-v1", purpose, game.id, str(game.round)]
    for actor in game.keys:
        fields.extend([actor, game.seeds[actor]])
    fields.extend(game.candidates)
    digest = hashlib.sha256(":".join(fields).encode()).digest()
    return game.candidates[int.from_bytes(digest, "big") % len(game.candidates)]
