"""Runnable examples for docs/customizing.md. No wallet or chain needed."""

from unittest.mock import patch

from application.backend.rules import ACTION_SECONDS, GRACE, Phase
from tests.backend.scenario import MatchCase, a, b, mod, wolf


class CustomizationTest(MatchCase):
    def test_extended_vote_is_visible_and_replayable(self):
        # Use a temporary rule so this example leaves other games unchanged.
        with patch.dict(ACTION_SECONDS, {Phase.VOTE: 210}):
            self.night(a)
            view = self.state.inspect(self.room)
            opened = view["history"][-1]["time"]
            self.assertEqual(view["due"], opened + 210)
            self.assertEqual(view["deadline"], opened + 210 + GRACE)

            # The last valid second is later than the original voting window.
            now = view["deadline"] - 1
            for voter in self.game.alive:
                self.submit(voter, "vote", wolf, now=now)
            self.submit(wolf, "reveal", self.key(wolf), now=now)
            self.submit(mod, "audit", self.key(mod), now=now)
            self.submit(b, "challenge", now=now)
            self.assertEqual(self.game.result["winner"], "village")
            self.assertEqual(self.game.challenges, [b])
