"""Build the same encrypted game for backend and Cartesi devnet tests."""

import json
import sys

from .scenario import MatchCase, players


class Transcript(MatchCase):
    def submit(self, actor, action, value=None, now=10):
        self.commands.append([actor, self.command(action, value)])
        return super().submit(actor, action, value, now)


def completed(room, accounts=players, honest=True, rng=None, *, wolf_win=False):
    _, wolf, a, b, _, _ = accounts
    match = Transcript()
    match.commands = []
    match.players = accounts
    match.initial_room = room
    match.setUp()
    if rng is not None:
        a, b = rng.sample(accounts[2:], 2)
    match.night(a, a if honest else b)
    if wolf_win:
        match.vote(b)
        match.night(next(p for p in accounts[2:] if p not in (a, b)))
    else:
        match.vote(wolf)
    match.audit()
    return match


def main(room, *accounts, honest=False, wolf_win=False):
    if len(accounts) == 9:
        from .pack_scenario import PaidPackScenario

        match = PaidPackScenario()
        match.initial_room = room
        match.players = accounts
        match.setUp()
        match.finish_wolf_win()
        match.send(match.wolves[0], "challenge")
        print(json.dumps(match.inputs))
        return
    match = completed(room, accounts, honest or wolf_win, wolf_win=wolf_win)
    match.send(accounts[3], "challenge")
    print(json.dumps(match.commands))


if __name__ == "__main__":
    main(
        *(arg for arg in sys.argv[1:] if arg not in ("--honest", "--wolf-win")),
        honest="--honest" in sys.argv,
        wolf_win="--wolf-win" in sys.argv,
    )
