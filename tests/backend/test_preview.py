from unittest import TestCase

from infrastructure.demo.serve import preview


class PreviewTest(TestCase):
    def test_busy_port_keeps_both_servers_on_loopback(self):
        with preview(0) as first, preview(first.server_port) as second:
            self.assertNotEqual(first.server_port, second.server_port)
            self.assertEqual(first.server_address[0], "127.0.0.1")
            self.assertEqual(second.server_address[0], "127.0.0.1")
