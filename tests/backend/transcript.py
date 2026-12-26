"""Build the same encrypted game for backend and Cartesi devnet tests."""

import json
import sys

from .scenario import MatchCase, players


class Transcript(MatchCase):
    def submit(self, actor, action, value=None, now=10):
        self.commands.append([actor, self.command(action, value)])
        return super().submit(actor, action, value, now)


def completed(room, accounts=players, honest=True):
    _, wolf, a, b, _, _ = accounts
    match = Transcript()
    match.commands = []
    match.players = accounts
    match.initial_room = room
    match.setUp()
    match.night(a, a if honest else b)
    match.vote(wolf)
    match.audit()
    return match


def main(room, *accounts, honest=False):
    match = completed(room, accounts, honest)
    match.send(accounts[3], "challenge")
    print(json.dumps(match.commands))


if __name__ == "__main__":
    main(*sys.argv[1:8], honest="--honest" in sys.argv[8:])
