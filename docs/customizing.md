# Your first Moonfall change

Use Python 3.11+, Node.js 24 and npm. Run `./start test` for fast tests with the Python harness. For interactive games, follow [Play Devnet](../README.md#play-devnet).

## Follow a game through Cartesi

Open `?view=learn` on the wallet site to compare honest and dishonest reports. Use `?view=explore` to browse public games or `?view=explore&match=ROOM` for a read-only replay. Neither page needs a connected wallet. Run `./start record` to capture the dishonest moderator replay locally. The [handoff](handoff.md) covers payout and storage checks.

## Run a local rules playground

Start with an encrypted game driven through the Python registry. No browser, wallet or Docker service is needed. Run from the repository root.

```sh
./start playground village
./start playground dishonest --stake 5000
./start playground timeout
./start playground pack --save pack-example.json
./start verify-match pack-example.json
```

The commands print the action order, replay verdict, individual credits and host share. In the dishonest example the moderator replaces the wolf’s target with another villager. Compare the moderator's net return with the honest run. The timeout example misses a night deadline and the moderator supplies the audit. The Pack fixture ends in a wolf victory. Choose a new output filename for each saved transcript.

To try a change, edit [the scenario driver](../tests/backend/playground.py) or the underlying Python rules and rerun the same command. Fresh runs generate fresh seat keys. Replay a single saved file to compare deterministic results. A changed rule may intentionally reject a transcript from an older game version.

## Give the village more time to vote

1. Finish any live matches and stop your disposable devnet with Ctrl+C.
2. In [rules.py](../application/backend/rules.py), change `Phase.VOTE: 180` to `Phase.VOTE: 210` in `ACTION_SECONDS`. Values are seconds. In a fresh ballot this gives the village three and a half minutes plus 30 seconds of grace. The ten-minute round limit still applies.
3. In [Game.tsx](../application/frontend/Game.tsx), change the `vote` entry in `titles` from `"Village vote"` to `"Town council"`. [Deadline.tsx](../application/frontend/Deadline.tsx) reads the deadline from the game, so it picks up the new time automatically.
4. Run `./start test`. Run `./start devnet` to build your updated machine. Start a wallet room to see the updated title or choose **Play solo** to try the new voting deadline.

For a focused Python check, run this after setup in the Python environment containing `cryptography`. If the launcher created a virtual environment, activate it with `source .venv/bin/activate`.

```sh
python3 -m unittest tests.backend.test_customization tests.backend.test_transitions.BallotTest
```

The [customization test](../tests/backend/test_customization.py) temporarily uses the longer window, submits votes at the last valid second and challenges the result. You can run it before editing any code.

## Follow a vote

A first ballot can have a discussion window. The guest rejects votes before `vote_opens`. Subsequent revotes start immediately. The selected target stays in the browser until the player presses **Cast public vote**. The Python backend receives a command shaped like this one. Your room, target and turn will differ.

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

1. [Controls.tsx](../application/frontend/Controls.tsx) calls `play("vote", target)`. [gameActions.ts](../application/frontend/gameActions.ts) adds the current room and turn. The zero stake and fee here mean voting charges no new stake.
2. [network.ts](../infrastructure/cartesi/network.ts) submits a wallet command to InputBox. The [Rollups adapter](../infrastructure/cartesi/rollups.py) receives sender and timestamp metadata.
3. [Registry.advance](../application/backend/registry.py) checks who sent the action and whether the turn is current. An authorized temporary signer acts for its registered seat. The registry works on a copy so a rejected vote leaves the original game intact.
4. [Game.play](../application/backend/game.py) checks that the player is alive, has not voted yet and selected an eligible target. The final vote triggers elimination or a runoff. Daytime votes are public. Night moves use encrypted boxes.
5. [Game.tsx](../application/frontend/Game.tsx) displays the updated state. A mined transaction can still contain a rejected action. Check **Wallet activity** to distinguish inclusion from acceptance.
6. At audit, [replay.py](../application/backend/replay.py) reconstructs gameplay and checks private evidence. [rewards.py](../application/backend/rewards.py) calculates the allocation. A player challenge checks that result again. On a blockchain, validators separately check the execution of the whole application.

## When your variant goes further

- For a new action, define who may act, what happens at timeout and what replay should verify. Add the button, command handling and a test for an invalid or repeated submission. Keep time and randomness reproducible from recorded inputs.
- For optional auto-signing, [session-actions.json](../application/session-actions.json) is shared by the guest and browser. Leave financial operations, challenges and new enrollments under wallet control.
- For reward changes, update the estimates and copy shown to players as well as the Python allocation. Test that payouts plus the host fee equal the amount locked. The [economics matrix](../tests/backend/test_matrix.py) checks this across stakes and sets of forfeiting players.
- For a Pack ability, start with the [player guide](pack.md). Edit the legal order and private report in [pack.py](../application/backend/pack.py) and the client choices and moderator response in [pack.ts](../application/frontend/pack.ts). Check [PackTurn.tsx](../application/frontend/PackTurn.tsx) and [Guide.tsx](../application/frontend/Guide.tsx) for player-facing changes. The browser cannot determine the winner by itself. The guest replays the encrypted inputs after the moderator opens the evidence.
- For a different player count, start from [Pack](../application/backend/pack.py) and [its tests](../tests/backend/test_pack.py). Review Classic and Pack assumptions in the draw, replay, reward math, [waiting relay](../infrastructure/networking/waiting.mjs), and lobby UI. Those are still specific to this game.

## Trying your changes on a chain

Follow [Local Cartesi and MetaMask](manual.md#local-cartesi-and-metamask) when you want wallet and token behavior. Python changes and changes to the shared session policy require a fresh machine build. A running deployment keeps its original image. Preserve the old snapshot and serve the matching UI for any active games. See [operations and recovery](operations.md) before deploying publicly.

## Follow one move through Devnet

Choose **Announce the wrong villager** under **Catch a cheating moderator** on Devnet. Open **Developer console** and find the first `kill` command in **Inputs**. The actor is the moderator and the value is the announced victim. In **Outputs**, find the response to `audit` and compare the violation's expected and actual addresses. **Disputes** shows the verification result and any player challenges. Use the replay slider to inspect the move that caused the discrepancy.

The browser controller in [bots.ts](../application/frontend/bots.ts) chooses actions. The [devnet transport](../infrastructure/cartesi/devnet.ts) uses funded Anvil wallets, checks InputAdded events and waits for the corresponding game notices. Run `./start test-devnet` with the local stack running to exercise all five modes.

## Testing Pack changes

Run these from the project root after setup.

```sh
python3 -m unittest tests.backend.test_pack_matrix tests.backend.test_pack tests.backend.test_pack_finance
node_modules/.bin/node --test tests/frontend/pack.test.mjs tests/frontend/speech.test.mjs
```

The rule matrix enumerates survivor combinations, attack priority, legal potion and shot outcomes, and invalid targets. The registry tests submit encrypted commands through the normal game entry point. The wallet integration test generates browser orders, passes them to Python and challenges a completed game. Use `./start test` for the full local suite and `./start devnet --test` for actual InputBox transactions on local Anvil.


Pack economics are in [economy.json](../application/backend/economy.json). The Python guest calculates returns in [rewards.py](../application/backend/rewards.py). The room form and relay use [economy.ts](../application/economy.ts). The gas allowance is a client estimate and the guest checks the declared margin. Update examples and expected amounts together when tuning payouts. Rebuild the image before accepting paid games.

## Finding the right module

| Change | Primary files |
| --- | --- |
| Page composition | [App](../application/frontend/App.tsx), [LobbyPage](../application/frontend/LobbyPage.tsx), [RoomPage](../application/frontend/RoomPage.tsx) |
| Room refresh and reconnect | [useGameConnection](../application/frontend/useGameConnection.ts), [useRooms](../application/frontend/useRooms.tsx) |
| Reservations | [Signed terms](../infrastructure/networking/reservation.ts), [waiting relay](../infrastructure/networking/waiting.mjs), [waiting room](../application/frontend/lobby/Waiting.tsx) |
| Reusable Cartesi reads | [Client](../infrastructure/cartesi/client.ts), [contracts](../infrastructure/cartesi/contracts.ts) |
| Token transfers | [Wallet UI](../application/frontend/wallet/Funds.tsx), [transfer and proof checks](../infrastructure/tokens/transfers.ts) |
| Guest input authorization and credits | [Commands](../application/backend/commands.py), [settlement](../application/backend/settlement.py) |
| Translations and styles | [English keys and Traditional Chinese strings](../application/frontend/messages.ts), [styles](../application/frontend/styles/) |

Change shared stake limits, fees and gas assumptions in [economy.json](../application/backend/economy.json). Keep the guest and frontend revisions aligned. For any incompatible change, preserve a verifier for the old format and update the relevant protocol, rules or economy revision. The deployment manifest records these versions with its machine hash. Rebuild and redeploy matching components.

Run `./start docs` after changing payout examples or the interactive guide. It refreshes the Markdown payout tables and prints the HTML guide to PDF with Chromium. Check the edited narrative and interactive examples too. Use `./start docs --check` to check the generated tables without writing files.
