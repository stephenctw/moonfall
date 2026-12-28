from application.backend.registry import Registry
from tests.backend.scenario import MatchCase, a, mod, players


class ReservedRoom(MatchCase):
    def command(self, action, value=None):
        cmd = super().command(action, value)
        if action in ("create", "join"):
            cmd["roster"] = players
        return cmd

    def test_outsider_and_changed_terms_rejected_before_debit(self):
        self.register("invites", 1)
        outsider = "0x" + "f" * 40
        self.reject(outsider, "join", self.public_key(a))
        self.reject(a, "join", self.public_key(a), roster=[])
        self.reject(a, "join", self.public_key(a), roster=players[::-1])
        self.send(a, "join", self.public_key(a))
        self.assertEqual(self.game.roster, players)
        self.assertNotIn(outsider, self.state.balances)

    def test_duplicate_missing_malformed_or_substituted_host(self):
        self.state = Registry()
        for roster in [
            None,
            [],
            players[1:],
            players[::-1],
            [mod] * 6,
            players[:-1] + ["bad"],
        ]:
            self.reject(mod, "create", self.public_key(mod), roster=roster)

    def test_replay_opens_orders_only_on_audit(self):
        self.night(a, a)
        self.assertNotIn("orders", self.game.result)
        self.vote(players[1])
        self.audit()
        orders = self.game.result["orders"]
        self.assertEqual(len(orders), 5)
        self.assertEqual(sum(v == "-" for v in orders.values()), 4)
        self.send(a, "challenge")
        self.assertEqual(self.game.result["orders"], orders)
