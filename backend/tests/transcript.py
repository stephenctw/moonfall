"""Generate a dishonest moderator game for the local CLI devnet smoke test."""

import json
import sys

from .scenario import MatchCase


class Transcript(MatchCase):
    def submit(self, actor, action, value=None, now=10):
        self.commands.append([actor, self.command(action, value)])
        return super().submit(actor, action, value, now)


def main(room, *accounts, honest=False):
    _, wolf, a, b, _, _ = accounts
    match = Transcript()
    match.commands = []
    match.players = accounts
    match.initial_room = room
    match.setUp()
    match.night(a, a if honest else b)
    match.vote(wolf)
    match.audit()
    match.send(b, "challenge")
    print(json.dumps(match.commands))


if __name__ == "__main__":
    main(*sys.argv[1:8], honest="--honest" in sys.argv[8:])
