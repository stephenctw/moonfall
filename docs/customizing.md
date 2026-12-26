# Your first Moonfall change

You can work on the Python rules and React screens without running a blockchain. Use Python 3.11+, Node.js 24 and npm. From the repository root, run `./start` and open [local practice](http://127.0.0.1:5173). The [practice guide](../README.md#start-a-practice-game) shows how to play all six seats in one browser.

## Give the village more time to vote

1. Finish and release any practice games you want to keep. Stop the server with Ctrl+C. Practice replays unfinished games with the code on disk, so changing rules can affect old matches.
2. In [rules.py](../application/backend/rules.py), change `Phase.VOTE: 180` to `Phase.VOTE: 210` in `ACTION_SECONDS`. Values are seconds. In a fresh ballot this gives the village three and a half minutes plus 30 seconds of grace. The ten-minute round limit still applies.
3. In [Game.tsx](../application/frontend/Game.tsx), change the `vote` entry in `titles` from `"Village vote"` to `"Town council"`. [Deadline.tsx](../application/frontend/Deadline.tsx) reads the deadline from the game, so it picks up the new time automatically.
4. Run `./start test`. Then run `./start`, create a fresh practice room and play through the first night. Reveal the victim’s role and look for your new heading and countdown. Restart `./start` after edits to rebuild the practice UI.

For a focused Python check, run this after setup in the Python environment containing `cryptography`. If the launcher created a virtual environment, activate it with `source .venv/bin/activate`.

```sh
python3 -m unittest tests.backend.test_customization tests.backend.test_transitions.BallotTest
```

The [customization test](../tests/backend/test_customization.py) temporarily uses the longer window, submits votes at the last valid second and challenges the result. You can run it before editing any code.

## Follow a vote

The selected target stays in the browser until the player presses **Cast public vote**. The Python backend receives a command shaped like this one. Your room, target and turn will differ.

```json
{
  "version": 1,
  "game": "pine-hollow",
  "turn": 8,
  "action": "vote",
  "value": "0x0000000000000000000000000000000000000002",
  "stake": 0,
  "fee": 0
}
```

1. [Controls.tsx](../application/frontend/Controls.tsx) calls `play("vote", target)`. [main.tsx](../application/frontend/main.tsx) adds the current room and turn. The zero stake and fee here mean voting charges no new stake.
2. [network.ts](../infrastructure/cartesi/network.ts) sends the command. Practice posts it to [practice.py](../infrastructure/practice.py). With a wallet, it submits the command to the InputBox contract. [rollups.py](../infrastructure/cartesi/rollups.py) reads the sender and timestamp from the input metadata.
3. [Registry.advance](../application/backend/registry.py) checks who sent the action and whether the turn is current. An authorized temporary signer acts for its registered seat. The registry works on a copy so a rejected vote leaves the original game intact.
4. [Game.play](../application/backend/game.py) checks that the player is alive, has not voted yet and selected an eligible target. The final vote triggers elimination or a runoff. Daytime votes are public. Night moves use encrypted boxes.
5. [Game.tsx](../application/frontend/Game.tsx) displays the updated state. A mined transaction can still contain a rejected action. Check **Wallet activity** to distinguish inclusion from acceptance.
6. At audit, [replay.py](../application/backend/replay.py) reconstructs gameplay and checks private evidence. [rewards.py](../application/backend/rewards.py) calculates the allocation. A player challenge checks that result again. On a blockchain, validators separately check the execution of the whole application.

## When your variant goes further

- For a new action, define who may act, what happens at timeout and what replay should verify. Add the button, command handling and a test for an invalid or repeated submission. Keep time and randomness reproducible from recorded inputs.
- For optional auto-signing, [session-actions.json](../application/session-actions.json) is shared by the guest and browser. Leave financial operations, challenges and new enrollments under wallet control.
- For reward changes, update the estimates and copy shown to players as well as the Python allocation. Test that payouts plus the host fee equal the amount locked. The [economics matrix](../tests/backend/test_matrix.py) checks this across stakes and sets of forfeiting players.
- For a different player count, review the six-seat assumptions in the draw, replay, reward math, [waiting relay](../infrastructure/networking/waiting.mjs), and lobby UI. Those are still specific to this game.

## Trying your changes on a chain

Follow [Local Cartesi and MetaMask](../README.md#local-cartesi-and-metamask) when you want wallet and token behavior. Python changes and changes to the shared session policy require a fresh machine build. A running deployment keeps its original image. Preserve the old snapshot and serve the matching UI for any active games. See [operations and recovery](operations.md) before deploying publicly.

## Follow one move through the demo

Choose **Announce the wrong villager** under **Catch a cheating moderator** in local practice. Open **Developer console** and find the first `kill` command in **Inputs**. The actor is the moderator and the value is the announced victim. In **Outputs**, find the response to `audit` and compare the violation's expected and actual addresses. **Disputes** shows the verification result and any player challenges. Use the replay slider to inspect the move that caused the discrepancy.

The browser controller in [bots.ts](../application/frontend/bots.ts) chooses actions. [simulate](../infrastructure/demo/__init__.py) feeds them through the same Python registry as manual play, in an isolated match. Run `python3 -m unittest tests.backend.test_demo` to verify isolation and replay. With `./start demo` running and Playwright Chromium installed, run `node tests/frontend/demo.mjs http://127.0.0.1:5176/` to exercise the static build. Substitute the printed URL if the launcher chose a different port.
