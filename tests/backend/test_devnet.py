"""Local stack startup checks without Docker or funding a wallet."""

from unittest import TestCase
from unittest.mock import patch

from infrastructure.deployment import devnet


class DevnetTest(TestCase):
    def test_ansi_deployment_marker_does_not_pick_validator(self):
        app = "0x" + "01" * 20
        log = (
            "✔ \033[36mcartesi-werewolf-example\033[39m contract deployed at "
            f"\033[36m{app}\033[39m\r\n✔ validator challenger 0x{'02' * 20}"
        )
        self.assertEqual(devnet.DEPLOYED.search(devnet.ANSI.sub("", log))[1], app)

    @patch("subprocess.Popen")
    def test_bad_attach_arguments_never_launch_services(self, launch):
        for args in (["mainnet"], ["0x1234"], ["0x" + "01" * 20, "--submit"]):
            with self.assertRaises(SystemExit):
                devnet.main(args)
        launch.assert_not_called()

    @patch("socket.socket")
    def test_existing_server_is_never_replaced(self, sock):
        connect = sock.return_value.__enter__.return_value.connect_ex
        connect.side_effect = lambda host: 0 if host[1] == 6751 else 1
        with self.assertRaisesRegex(SystemExit, "6751"):
            devnet.check_ports(False)
        devnet.check_ports(True)
        connect.return_value = 0
        connect.side_effect = None
        with self.assertRaisesRegex(SystemExit, "5174"):
            devnet.check_ports(True)
