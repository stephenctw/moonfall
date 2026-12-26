from .scenario import MatchCase, a, mod, wolf

signer = "0x" + "ef" * 20


class SessionTest(MatchCase):
    def setUp(self):
        super().setUp()
        self.register("optional", count=1)
        cmd = self.command("join", self.public_key(wolf))
        self.state.advance(wolf, dict(cmd, session=signer), 10)
        for player in self.players[2:]:
            self.send(player, "join", self.public_key(player))
        self.draw()
        self.send(mod, "deal", self.roles())

    def test_only_registered_room_and_seat(self):
        self.reject(signer, "confirm", owner=a)
        self.reject(a, "confirm", owner=wolf)
        self.reject(signer, "confirm")
        self.reject(signer, "confirm", owner=wolf, session=signer)
        self.room = self.initial_room
        self.reject(signer, "move", self.box(wolf, "move", "1"), owner=wolf)
        self.room = "optional"
        self.state.advance(signer, dict(self.command("confirm"), owner=wolf), 10)
        self.assertEqual(self.game.confirmed, [wolf])
        self.assertEqual(self.game.history[-1]["actor"], wolf)
        self.assertNotIn(signer, self.state.balances)

    def test_manual_override_wallet_revoke_and_no_reenrollment(self):
        self.reject(signer, "revoke", owner=wolf)
        self.reject(a, "revoke")
        self.send(wolf, "confirm")
        for player in self.players[2:]:
            self.send(player, "confirm")
        self.state.advance(wolf, dict(self.command("revoke"), turn=1), 10)
        self.assertFalse(self.state.inspect(self.room)["sessions"])
        move = self.box(wolf, "move", "1")
        self.reject(signer, "move", move, owner=wolf)
        self.reject(wolf, "move", move, session=signer)
        self.send(wolf, "move", move)

    def test_session_cannot_charge_or_close_seat(self):
        self.reject(signer, "create", owner=wolf, game="more")
        self.reject(signer, "timeout", now=self.game.deadline, owner=wolf)
        self.send(a, "timeout", now=self.game.deadline)
        self.assertFalse(self.state.inspect(self.room)["sessions"])
        self.reject(signer, "challenge", now=self.game.result["time"], owner=wolf)
        self.send(wolf, "challenge", now=self.game.result["time"])
