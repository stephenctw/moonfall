import hashlib
import secrets
import unittest
from copy import deepcopy

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from application.backend.crypto import draw_commitment, drawn_moderator, drawn_wolf
from application.backend.game import Game
from application.backend.registry import Registry

players = [f"0x{i:040x}" for i in range(6)]
mod, wolf, a, b, c, d = players


class MatchCase(unittest.TestCase):
    """Drive real encrypted games through Registry.advance, without network services."""

    players = players
    stake = 2500
    initial_room = "first"

    def setUp(self):
        self.state = Registry()
        self.start(self.initial_room)

    @property
    def game(self):
        return self.state.games[self.room]

    def command(self, action, value=None):
        if action in ("create", "join") and isinstance(value, str):
            p = next(
                (p for p in self.players if self.public_key(p) == value),
                self.players[0],
            )
            value = {
                "key": value,
                "commit": draw_commitment(self.room, p, self.seeds[p]),
            }
        return {
            "game": self.room,
            "version": 1,
            "action": action,
            "value": value,
            "stake": self.stake,
            "fee": 100 if self.stake else 0,
            "turn": 1 if action == "create" else self.game.turn,
        }

    def send(self, actor, action, value=None, now=10):
        notice = self.submit(actor, action, value, now)
        if (
            action in ("timeout", "vote")
            and self.game.phase == "audit"
            and self.game.interruption
        ):
            self.submit(self.players[0], "audit", self.key(self.players[0]), now)
        return notice

    def submit(self, actor, action, value=None, now=10):
        return self.state.advance(actor, self.command(action, value), now)

    def reject(self, actor, action, value=None, now=10, **overrides):
        before = deepcopy(vars(self.state))
        cmd = {**self.command(action, value), **overrides}
        with self.assertRaises(ValueError):
            self.state.advance(actor, cmd, now)
        self.assertEqual(vars(self.state), before)

    def public_key(self, p):
        return (
            self.keys[p]
            .public_key()
            .public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
            .hex()
        )

    def key(self, p):
        return self.keys[p].private_numbers().private_value.to_bytes(32, "big").hex()

    def box(self, player, kind, order):
        shared = self.keys[self.players[0]].exchange(
            ec.ECDH(), self.keys[player].public_key()
        )
        cipher = AESGCM(hashlib.sha256(shared).digest())
        context = f"{self.room}:{kind}:{player}".encode()
        nonce = hashlib.sha256(context).digest()[:12]
        return (nonce + cipher.encrypt(nonce, order.encode(), context)).hex()

    def register(self, room, count=6, open_draw=True):
        self.room = room
        self.keys = {p: ec.generate_private_key(ec.SECP256R1()) for p in self.players}
        fixture = Game(room, self.players[0], self.stake)
        fixture.keys = {p: self.public_key(p) for p in self.players}
        while drawn_wolf(fixture, self.key(self.players[0])) != self.players[1]:
            self.keys[self.players[0]] = ec.generate_private_key(ec.SECP256R1())
        fixture.keys = {p: self.public_key(p) for p in self.players}
        self.seeds = {p: secrets.token_hex(32) for p in self.players}
        while drawn_moderator(room, fixture.keys, self.seeds) != self.players[0]:
            self.seeds[self.players[0]] = secrets.token_hex(32)
        for i, p in enumerate(self.players[:count]):
            self.send(p, "join" if i else "create", self.public_key(p))

        if count == 6 and open_draw:
            self.draw()

    def draw(self):
        for p in self.players:
            self.send(p, "draw", self.seeds[p])

    def roles(self, assignment="WVVVV"):
        return {
            p: self.box(p, "role", r)
            for p, r in zip(self.game.seats, assignment, strict=True)
        }

    def start(self, room, assignment="WVVVV"):
        self.register(room)
        self.send(self.players[0], "deal", self.roles(assignment))
        for p in self.game.seats:
            self.send(p, "confirm")

    def orders(self, target, overrides=None):
        for p in self.game.alive:
            move = str(self.game.seats.index(target)) if p == self.players[1] else "-"
            order = (overrides or {}).get(p, move)
            self.send(p, "move", self.box(p, f"move:{self.game.round}", order))

    def night(self, target, actual=None):
        self.orders(target)
        self.send(self.players[0], "kill", actual or target)
        self.check()

    def check(self, now=10):
        finish = self.players[1] not in self.game.alive or len(self.game.alive) <= 2
        self.send(self.players[0], "check", "finish" if finish else "continue", now=now)

    def vote(self, target):
        for p in self.game.alive:
            self.send(p, "vote", target)
        self.check()

    def audit(self):
        moderator = self.players[0]
        self.send(moderator, "audit", self.key(moderator))
        self.assertEqual(sum(self.game.result["payouts"].values()), self.stake * 6)
        return self.game.result
