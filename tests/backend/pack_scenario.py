"""Encrypted fixtures shared by unit tests and the local Anvil driver."""

from application.backend.pack import assignment, card
from application.backend.registry import Registry
from tests.backend.scenario import MatchCase


class PackScenario(MatchCase):
    initial_room = "festival"
    stake = 0
    players = tuple(f"0x{i:040x}" for i in range(9))

    def command(self, *args, **kwargs):
        return {
            **super().command(*args, **kwargs),
            "capacity": 9,
            "discussion": 30,
            "fee": 50 if self.stake else 0,
        }

    def setUp(self):
        self.state = Registry()
        self.register(self.initial_room, 9)
        self.draw()
        self.mod = self.players[0]
        self.team = assignment(self.game, self.key(self.mod))
        self.send(
            self.mod,
            "deal",
            self.roles([card(self.game, self.team, p) for p in self.game.seats]),
        )
        for p in self.game.seats:
            self.send(p, "confirm")
        self.wolves = [p for p, r in self.team.items() if r == "W"]
        self.villagers = [p for p, r in self.team.items() if r == "V"]
        self.special = {r: p for p, r in self.team.items()}

        self.now = 10
        self.h = self.special["H"]
        self.c = self.special["C"]
        self.s = self.special["S"]

    def index(self, p):
        return str(self.game.seats.index(p))

    def step(self, orders, reports=None, fallen=None):
        g = self.game
        tag = f"{g.stage}:{g.round}"
        for p in dict.fromkeys([*orders, *g.alive]):
            if p in g.alive:
                choice = orders.get(p, "-")
                if choice in g.seats:
                    choice = self.index(choice)
                self.send(p, "move", self.box(p, "move:" + tag, choice), self.now)
        if reports is not None:
            value = {
                p: self.box(p, "report:" + tag, reports.get(p, "-")) for p in g.alive
            }
            self.reject(self.mod, "kill", {}, self.now)
        else:
            value = [p for p in g.alive if p in fallen]
            if value:
                self.reject(self.mod, "kill", value * 2, self.now)
        self.send(self.mod, "kill", value, self.now)

    def hunt(self, prey, reverse=False, spent=False, lie=False):
        wolves = [p for p in self.wolves if p in self.game.alive]
        if reverse:
            wolves.reverse()
        orders = {w: self.h for w in wolves}
        orders[wolves[0]] = prey
        orders[self.s] = wolves[-1]
        self.step(
            orders,
            {self.s: "V" if lie else "W", self.c: "-" if spent else self.index(prey)},
        )

    def vote_out(self, victim, shot=None):
        self.send(self.mod, "check", "continue", self.now)
        self.now = self.game.vote_opens
        self.reject(victim, "vote", victim, self.now - 1)
        for p in self.game.alive:
            self.send(p, "vote", victim, self.now)
        self.assertEqual(self.game.stage, "ballot")
        self.step({self.h: shot or "-"}, fallen=[victim, shot])

    def audit(self):
        self.send(self.mod, "check", "finish", self.now)
        self.send(self.mod, "audit", self.key(self.mod), self.now)
        self.send(self.villagers[-1], "challenge", now=self.now + 1)
        return self.game.result


class PaidPackScenario(PackScenario):
    stake = 2500
    players = tuple(f"0x{i:040x}" for i in range(101, 110))

    def setUp(self):
        self.inputs = []
        super().setUp()

    def submit(self, actor, action, value=None, now=10):
        command = self.command(action, value)
        notice = super().submit(actor, action, value, now)
        self.inputs.append((actor, command))
        return notice

    def finish_wolf_win(self):
        self.hunt(self.h)
        self.step({self.c: self.s}, {self.h: "+"})
        self.step({self.h: self.c}, fallen=[self.h, self.s, self.c])
        self.send(self.mod, "check", "finish")
        self.send(self.mod, "audit", self.key(self.mod))
