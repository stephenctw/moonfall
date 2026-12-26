# Moonfall · Cartesi Werewolf

**Build a decentralized game with Python and React.** Fork Moonfall, change a rule in Python, and try it in the browser. Local practice needs no wallet, Solidity, or knowledge of Cartesi dispute resolution.

Moonfall is a six-seat Werewolf game with one wolf, four villagers and a moderator. The same Python rules run in practice and inside the Cartesi Machine. On a local chain you can also try MetaMask, test token deposits and withdrawals, and independent verification. [Public deployments](#deploy-to-devnet-testnet-or-mainnet) are experimental.

[Developer quickstart](docs/customizing.md) · [Interactive rules](docs/game-flow.html) · [Printable guide](docs/game-flow.pdf) · [Game map](docs/game-map.png) · [Operations and recovery](docs/operations.md)

## Try a free match

Run `./start` and choose **Play solo** for one human and five bots, **Pass and play** for two people sharing a device and four bots, or **Watch a match** for six bots. Human players take the first available non-moderator seats after the random draw. The computer handles setup, reveals and the final audit. Solo play shows your role automatically. In pass and play, hand over the device before tapping **Show my role**. At night sleep or hunt. During the day cast a public vote. Bots pick randomly from legal targets, avoiding themselves when possible.

**Catch a cheating moderator** offers two cases. **Announce the wolf** produces an immediate apparent village win. **Announce the wrong villager** substitutes a different villager on the first night. Play continues through the public vote, and any later hunt follows the wolf’s order. Both cases expose the false announcement at audit. Use **Jump to discrepancy** to compare the announcement with the verified order. **Challenge result** submits a player challenge and rechecks the verdict and payouts. Live validator disputes use a separate PRT process.

Every bot match uses simulated 2,500 CTSI deposits. There are no wallet requests, gas fees, token transfers or withdrawals. Time advances one second per input and pauses while you decide. The demo keeps keys in memory and clears the match when you leave. All seats share a device, so use this mode for practice only. Wallet-connected rooms have no built-in bots.

Open **Developer console** below the replay to inspect commands, state, responses and challenges. The display hides one-game private keys. In manual rooms it shows the recorded gameplay history and current result.

### Standalone browser demo

Run `./start demo` with Node.js 24, npm, Python 3.11+ and curl. Open the URL printed by the launcher. It uses [port 5176](http://127.0.0.1:5176/) by default and selects a free port if needed. The build caches a checksum-verified Pyodide runtime. The first match loads about 14 MB of engine files before compression. A browser worker runs the Python registry locally. No practice server, chat relay, wallet or RPC service is needed.

For static HTTPS hosting use `./start build-demo` and publish only `.moonfall/demo/`. The optional **Publish free practice** workflow runs manually on main after GitHub Pages is configured for GitHub Actions. It tests the static site before deployment. Keep the regular practice server on loopback.

## Start a practice game

For manual play with six seats, use the room controls below the free demo choices.

With Python 3.11+, Node.js 24 and npm installed, run

```sh
./start
```

Open [the village](http://127.0.0.1:5173). The first start downloads dependencies. Python needs the cryptography package or venv and pip to install it. Docker and a wallet are optional for practice. Stop with Ctrl+C. Practice restores compact balance totals and replays active rooms with their original timestamps from `.moonfall.sqlite3` on restart. It has no InputBox. Keep the journal private. Deadlines continue during downtime.

1. Enter a short room name, leave the deposit free, and create the room. This creates an off-chain reservation. You can leave for free before registration starts.
2. Use the suggested **Switch to** button to seat the other five people. Click **Join room** on each seat. When six are ready, switch to the first seat and click **Start registration**. Switch through the other five seats and click **Register seat**. The first seat has no special role in the draw.
3. Switch through the pending seats to open their contributions automatically. Once the draw names a moderator, switch to that seat to trigger the automatic deal, then switch through the five player seats. Each active seat decrypts and confirms its role automatically. For a group on one computer, keep other players away from the screen when checking roles.
4. At night every villager sleeps and the wolf selects a victim. The moderator sees the wolf's selection and announces a victim. Change the selection to demonstrate misconduct.
5. Switch to the fallen player and reveal the role. Each survivor selects a candidate and clicks **Cast public vote**. Everyone can see who voted for whom as votes arrive. On a tie, all survivors vote again on the two or three leading candidates. A four-way tie draws three names for the revote. The village wins by eliminating the wolf. The wolf wins at parity.
6. The moderator runs verification. Review the history, rerun verification as a player, and release the test credits once. Open **All rooms** to start another game at any point.

Practice seats can impersonate each other by design. Each browser stores separate ephemeral game keys in local storage. Use **Back up or restore this seat** before leaving the original browser. A passphrase protects the game key file. Store both separately. InputBox replay reconstructs submitted actions and published evidence. It cannot recover a private key that has never been submitted. The published reveal keys belong only to this game. Never use a wallet key for a game key.

## Make it your own

Most changes belong in [application/](application/). Start with the [first-change walkthrough](docs/customizing.md) to change a voting window and follow one vote through the system.

| I want to change | Start here |
| --- | --- |
| Turn lengths, grace periods or revotes | [rules.py](application/backend/rules.py) |
| Legal actions and win conditions | [game.py](application/backend/game.py) and [replay.py](application/backend/replay.py) |
| Stakes, rewards and forfeitures | [rewards.py](application/backend/rewards.py) |
| Turn buttons, targets or the game screen | [Controls.tsx](application/frontend/Controls.tsx), [Game.tsx](application/frontend/Game.tsx) and [Village.tsx](application/frontend/Village.tsx) |
| Colors, typography and layouts | [theme.css](application/frontend/theme.css) |
| The data exchanged with Python | [model.ts](application/frontend/model.ts) and [registry.py](application/backend/registry.py) |

[Infrastructure](infrastructure/) handles the Cartesi input loop, wallets, session keys, token transfers, networking and deployment. Keep the same command and state formats to reuse those pieces. The [test suite](#headless-tests) exercises both layers.

Run commands from the repository root. If you used the previous layout, npm now runs here, Python tests live under `tests.backend`, and the browser scripts live in `tests/frontend/`. The `./start` commands are unchanged.

## Local Cartesi and MetaMask

Use Docker with Compose, Buildx and Linux riscv64 emulation. This project pins the PRT-capable CLI 2.0.0-beta.1, SDK 0.12.0-beta.1 and guest tools 0.18.1. The launcher uses the SDK's emulator to avoid conflicts with older host binaries.

```sh
./start deploy devnet
# In another terminal, use the contract address printed by Cartesi
./start mock 0xYOUR_APPLICATION_ADDRESS
./start web 0xYOUR_APPLICATION_ADDRESS
```

Open [the wallet UI](http://127.0.0.1:5174). Use a disposable development wallet with a funded local account for each seat. Configure MetaMask for chain 31337 at http://127.0.0.1:6751/anvil (ETH). Verify the endpoint if another network already uses that chain ID. Inputs go to InputBox. The browser polls the application inspect endpoint for game state and reads DaveConsensus for the result input's finality. A mined transaction can still be rejected by the game. Keep the original tab open or return to the room after the node catches up.

### Deposits, rewards and withdrawals

On a fresh devnet, `./start mock APP` deploys the development token from Anvil account 9 and funds the first six test accounts through the Portal. Run it only on this disposable chain. Use `./start mock` without an address to deploy the token alone. Each account can call the local token's faucet once. Free games require no deposit.

In the lobby, open **Test CTSI**. **Approve and deposit** requests an exact allowance followed by the Portal transaction. If the second transaction is declined, review the remaining allowance in your wallet. Only deposits from the pinned ERC-20 Portal for the configured token are credited. Whole tokens can be staked. Fractional units remain withdrawable with 18-decimal precision. Mined inputs can still be rejected. Check the updated rollup balance before retrying.

Registering a seat on-chain locks one stake. Settlement returns the allocation to each seat's own provisional balance once. Winners may play again or **Request withdrawal** for any available amount, including just their winnings. Each request debits the sender and emits an ERC-20 transfer voucher addressed to that sender. **Check and claim** verifies the output against the recorded recipient and amount, waits for a proof and simulates execution. Retry the check after Dave accepts the epoch. Execution may be relayed by anyone and can pay only the voucher's fixed recipient once.

The 4% fee from every seat in a filled room accrues in a separate ledger. Only the wallet pinned in the guest image can sign **Request profit withdrawal**. The input cannot specify a beneficiary or delegate, and profit cannot cover stakes. The local fixture uses Anvil account 9. There is no key rotation or administrative sweep. For a multisig, submit the InputBox call from the multisig itself. The current MetaMask UI expects a directly connected account.

### Deploy to devnet, testnet or mainnet

Run `./start deploy --help` for a reminder. Use Linux or WSL with the Docker setup above, Node.js 24, npm, tar and flock. Each public build pins one network, CTSI token, Portal and operator wallet. Only that operator can withdraw the 4% hosting fee. Use a public wallet address you control in MetaMask. Never pass a seed phrase or private key.

| Command | Network | Currency | Claim staging period |
| --- | --- | --- | --- |
| `./start deploy devnet` | Local Anvil · 31337 | Mock token | Local CLI settings |
| `./start deploy testnet 0xOPERATOR` | Sepolia · 11155111 | Test CTSI | 30 blocks |
| `./start deploy mainnet 0xOPERATOR` | Ethereum · 1 | Real CTSI | 7,200 blocks |

**Mainnet is an unaudited beta configuration.** The staging periods are project defaults for Dave claims, independent of gameplay deadlines. Review them in [the network profiles](infrastructure/tokens/networks.json) before deployment. These profiles use zero salt, no sentries, no sentry manager and no emergency withdrawal drive. Normal withdrawals depend on validators progressing and finalizing outputs. Before risking real funds, test validator recovery, disputes, node lag against turn deadlines, deposits and both player and operator withdrawals on Sepolia.

#### Optional local settings

Run `./start env` to create an owner-only, Git-ignored `.env` from [.env.example](.env.example). Existing files are preserved. For Sepolia, set `TESTNET_OPERATOR` to the public address of the MetaMask account that will sign and receive hosting fees. For Ethereum, use the separate `MAINNET_` fields. Practice and devnet need no configuration.

```sh
./start env
# Edit .env and set TESTNET_OPERATOR
./start deploy testnet
# After registration, set TESTNET_APP, TESTNET_NODE_URL and TESTNET_CHAT_URL
./start site testnet
```

Keep private keys, seed phrases, signer endpoints and API secrets out of these settings. The operator is public in the machine image. The app address, HTTPS node URL, optional public chain RPC and required WSS relay URL are published with the site. MetaMask signs the deployment. Validator and keeper signing remain separate.

Explicit command arguments override shell settings, which override the matching fields in the root `.env`. The existing `VITE_RPC_URL` and `VITE_CHAT_URL` shell overrides take priority over network-specific URLs. The launcher reads only the listed fields. Changing the address in `.env` affects new builds only. `--resume` uses the operator saved in the snapshot.

#### 1. Prepare a public snapshot

Following [DOOM Arena's deployment](https://github.com/Mugen-Builders/doom-arena#readme), keep the machine snapshot, PRT validator and static website separate. Moonfall uses the [Dave v3.0.0-beta.1 release](https://github.com/cartesi/dave/releases/tag/v3.0.0-beta.1) with its matching [Rollups Node CLI](https://github.com/cartesi/rollups-node/blob/v2.0.0-beta.1/cmd/cartesi-rollups-cli/root/deploy/application.go). The wallet calls the [Dave app factory](https://github.com/cartesi/dave/blob/v3.0.0-beta.1/cartesi-rollups/contracts/src/IDaveAppFactory.sol) directly. The release supplies each network's factory, Portal and InputBox addresses. Token addresses come from the published [Sepolia](https://unpkg.com/@cartesi/token@1.9.0/deployments/sepolia/CartesiToken.json) and [mainnet](https://unpkg.com/@cartesi/token@1.9.0/deployments/mainnet/CartesiToken.json) deployments.

Replace placeholders in these examples. Use `mainnet` in place of `testnet` for Ethereum. The build-only command exits without opening a wallet or contacting a public chain.

```sh
./start deploy testnet 0xOPERATOR --build-only
./start deploy testnet --resume
```

The single command without `--build-only` does both steps. Keep the printed `.moonfall/NETWORK/HASH/` directory. It contains `manifest.json`, `snapshot.tar.gz` and `SHA256SUMS`. Resume and site builds verify the archive checksum. The next build replaces the shared SDK image under `.cartesi/`. Resume and site use the most recent manifest for the selected network. Back up each release and its source revision. Copy all three files to each validator host and compare the checksum with a trusted copy.

#### 2. Review and sign

Prepare a synced Rollups Node and a funded PRT validator on the target network **before signing**. Epoch zero starts at deployment. The launcher runs the local devnet infrastructure only. Provision public hosts, RPC, database, monitoring and validator signers separately.

Open [the local review page](http://127.0.0.1:5175) in MetaMask's browser profile. Check the operator, machine hash and chain. **Connect and check** verifies the contracts, predicts the application and consensus addresses, and estimates gas. **Deploy with MetaMask** requests a separate signature. Mainnet also requires typing `MAINNET`. Keep the transaction hash. If interrupted, run `--resume` and check again. An existing matching application is verified and reused. Wait for a pending transaction before retrying. Stop the review page with Ctrl+C.

#### 3. Register the machine and run validators

On each validator host, configure the matching CLI 2.0.0-beta.1 with the node's database (`CARTESI_DATABASE_CONNECTION`) and chain RPC (`CARTESI_BLOCKCHAIN_HTTP_ENDPOINT`). In the directory containing the snapshot, use a fresh image directory and the application address shown after verification.

```sh
sha256sum -c SHA256SUMS
mkdir image
tar -xzf snapshot.tar.gz -C image
cartesi-rollups-cli app register --prt -n moonfall -a 0xAPPLICATION -t "$PWD/image"
```

Keep template hash verification enabled. Start the node and validator services, confirm they track the application and advance epochs, and keep them running independently of the website. Registration alone does not run a validator.

#### 4. Build the player website

Expose the node's `/inspect/0xAPPLICATION` and `/rpc` through HTTPS. Restrict CORS to the site origin, rate-limit requests and keep administrative methods private. On the build machine run

```sh
VITE_CHAT_URL=wss://YOUR_RELAY VITE_RPC_URL=https://YOUR_PUBLIC_ETHEREUM_RPC ./start site testnet 0xAPPLICATION https://YOUR_CARTESI_NODE
```

The command verifies the on-chain contracts, machine hash and inspected guest settings, then prints the static `site/` directory to host over HTTPS. Only publish that directory. All Vite values are public. Use a browser-accessible chain RPC. The waiting room and optional chat share `VITE_CHAT_URL=wss://...` at build time and a reverse proxy to the relay configured with `CHAT_ORIGIN`, `VITE_NODE_URL` and `VITE_APP`. Public networks use manual wallet signing.

### Waiting rooms, registration and wallet approval

The UI reserves seats on the shared WebSocket relay. Create and join use an off-chain wallet message. Leaving needs no signature. Keep the tab connected or the relay will drop your reservation. No waiting-room action sends an InputBox transaction or locks funds. A room expires after 30 minutes. The first remaining seat leads registration. Once six are ready, that seat chooses **Start registration**. The relay freezes changes for up to two minutes while waiting for the new game. If a wallet request is declined, wait for the reservation to reopen. Check wallet activity before retrying a pending transaction.

The first registration creates the actual game. Everyone else selects **Register seat**. On-chain registration is permissionless and each accepted input locks its own stake. Reservations are a UI convenience. They cannot guarantee attendance, prevent another caller taking a seat or make all six transactions atomic. The registration timeout returns incomplete room stakes. Gas already spent is unrecoverable. Chat is available after registration. A relay restart drops reservations, while registered games continue independently.



Keep the room open with the correct account selected. After the last player joins, each client requests a signature to open its contribution. The selected moderator’s client then prepares the encrypted deal. When a player receives a valid wolf or villager role, their client requests confirmation. By default, approve each transaction in MetaMask. The client remembers attempted submissions across refreshes. If a request is declined or the chain is slow, check the wallet before using the retry button. An unreadable or unknown role is never auto-confirmed.

Before each seat’s first registration transaction, the local devnet dialog offers **Auto-sign this game**, initially unchecked. Public networks use manual confirmation. If you check it, the MetaMask transaction registers a fresh temporary signer for that seat and room. The tab can then sign draw openings, deals, confirmations, night moves, announcements, votes, reveals and verification. You still choose your moves. Each vote takes one transaction, including on a revote. Timeouts, challenges, revocation and new games always require your wallet. Chat uses a separate off-chain signature.

The temporary key stays in tab memory and is separate from the role key. Reloading returns you to manual signing. **Revoke auto-sign in MetaMask** discards the tab key immediately. Approve the revocation to remove the registered permission in the game, even if you have already refreshed. If declined, the permission remains registered until revoked or the match closes. Closing a match clears all its permissions.

This option is for the local Anvil devnet. It uses `anvil_setBalance` to give each new signer 0.01 test ETH for gas. The player wallet never funds the session. If the local RPC lacks this method, leave auto-sign unchecked. Never share a wallet private key with the application.

### Reproduce a dispute

Start a fresh isolated devnet instead of the normal PRT session.

```sh
./start dispute
# After both validators start, in another terminal
./start verify 0xYOUR_APPLICATION_ADDRESS
```

The verifier uses local unlocked Anvil accounts, funds the seats through the Portal, creates a room and submits 32 gameplay inputs including a dishonest kill, reveal, audit and player challenge. The first tournament covers the initial empty epoch. The script advances the scripted vandal's timeout on Anvil, checks the honest commitment won, copies the public epoch 1 checkpoint from the challenger to the scripted validator, then verifies the game epoch tournament. Both epochs must contain an actual validator match and the honest commitment must win. The verifier checks that Dave finalized the audit input, validates the settlement notice against the application contract, rejects an altered notice and reconciles custody. This takes several minutes and advances the local chain clock. Run it once on a fresh deployment without unrelated games. The devnet node names, validator accounts and port are specific to this CLI configuration. Quit the Cartesi process with q.

A game challenge reruns the deterministic verifier on recorded evidence. It cannot open a Dave tournament by itself. Independent validators dispute conflicting machine commitments at epoch scope. A dispute can delay settlement of later inputs. It does not lock a player's account or prevent another game from progressing. The application emits provisional allocations as notices. Replaying the same program cannot correct a defect in its rules. Future independent validators should compare execution commitments against the deployed machine image.

## Communication

Join chat from a seated browser. Wallet sessions sign a one-use room challenge off-chain. Voice requires an explicit click and microphone permission. Open two browser windows on different seats to try it. Leaving voice, closing chat or switching rooms stops microphone capture.

The loopback WebSocket relay (5273 for practice, 5274 for wallet rooms) forwards text and 16 kHz mono audio to room members. It has no history store. The relay can read messages and audio. This is a local demo without end-to-end encryption or remote access. Messages and audio never enter the game journal or blockchain and cannot be challenged. Private conversations and collusion are outside the replay guarantee.

Each seat registers a fresh P-256 public key and commits to a private draw contribution. After the sixth registration, each seat opens its contribution. The guest checks each commitment and hashes the room ID, addresses, keys and openings in registration order. The result selects one of the six seats as moderator. The order in which openings arrive has no effect. A participant can still refuse to open and lose their deposit.

The deal derives the wolf from the committed moderator secret, room ID and ordered seat addresses and public keys. Replay checks that draw after the moderator reveals the one-game secret. This detects substitution after registration. It assumes independently generated seat keys and cannot prevent a moderator colluding with the other participants or abandoning unfavorable rooms. Roles and night orders use ECDH and AES-GCM. The moderator never needs the players' private keys. Day votes send the candidate address in plaintext. Each living player may vote once per ballot, including for themselves. Accepted choices are final and public in match history. The last vote triggers counting.

## Fees and incentives

Practice starts each seat with 100,000 credits. Chain balances start at zero. Paid rooms start at 2,500 per seat. All six participants post the same amount. Each registration binds the stake and gas allowance to the approved terms. Paid wallet registration requires a recent gas check, a responsive node and sufficient balance. The UI blocks registration if the local fee estimate exceeds one third of the moderator bonus. Unfilled rooms refund in full. Once a room fills, the host earns 4% of each stake at settlement, including timeouts and invalid games. Only the pinned operator can withdraw that profit.

For six deposits of 2,500 the total is 15,000. The host gets 600 and the seats share 14,400. A verified village win pays four villagers 2,900 each and the moderator 2,800. A wolf win pays the wolf 4,400, four villagers 1,800 each and the moderator 2,800. These returns scale with the gross stake.

| Outcome at 2,500 test CTSI | Change before gas |
|---|---:|
| Each winning villager, including eliminated villagers | +400 |
| Winning wolf | +1,900 |
| Each losing villager | −700 |
| Losing wolf | −2,500 |
| Honest moderator | +300 |
| Server operator | +600 |

The lobby reserves 2.4 million gas per seat for normal play, public ballots, retries and token transactions. Wallet mode refreshes the RPC gas price every 30 seconds and uses the higher of the entered price and 150% of the quote. The player supplies a CTSI per ETH estimate. The smallest bonus must cover three times the estimated fee. At 1 gwei and 125,000 CTSI per ETH, the 300 CTSI reserve requires a 7,500 CTSI stake. Actual costs can exceed the estimate. The rollup checks the declared fee and cannot independently price gas or tokens. Testnet tokens have no guaranteed market value.

A confirmed offender receives zero. After the host fee, the remaining participants split the entire net pool equally, including an honest moderator and eliminated players. One offender leaves five payments of 2,880. Two offenders leave four payments of 3,600. A missed audit costs the moderator their full stake. Independent violations accumulate once per seat. A bad sleep order does not excuse a missed vote. An invalid hunt or wrong announcement can excuse later dependent absences. If nobody is eligible for redistributed funds, everyone receives the net deposit. The operator never receives the forfeiture. No penalty reserve accumulates.

Replay checks the deal, orders and victim announcements. A bad deal invalidates dependent duties, so the moderator bears responsibility for failed role delivery. A missing audit prevents verification of the hidden evidence. In that case the moderator bears the penalty. Withholding can still benefit a losing accomplice.

## Turn and round clocks

When you owe an action, a sticky clock shows the local deadline and counts down through grace. Use **Your action** to jump to the controls. The clock and lobby highlight your turn in amber at 60 seconds, pulse red at 30 seconds and pulse faster at 10 seconds. Reduced motion keeps the color and text warnings without animation. The browser tab tracks your earliest pending turn across rooms. Enable **Turn alerts** to hear reminders and receive background notifications where supported.

Each night starts a ten-minute round. An elimination always grants the full 150-second reveal window, even beyond the round boundary. Each required action gets its own clock. Simultaneous players start together. Submitting removes a player from the waiting list without extending anyone else's deadline. A tied first ballot always opens a revote. If necessary the round extends just enough to allow 90 seconds including grace. Further revotes must fit the round deadline.

**Tied votes.** A 2–1–1 result eliminates the sole leader. A 2–2 split keeps both leaders on the ballot. In a 1–1–1–1 split, the game draws three of the four for the ballot. Everyone still alive votes again, including the player left off the ballot. After three revotes, or when less than 90 seconds remain after a revote, a remaining tie triggers a draw to eliminate one of the tied leaders. That player reveals normally. Play continues until the wolf is eliminated or reaches parity.

Both draws use the six original contributions in registration order, the room, round, draw purpose and tied candidates. The draw is public and predictable once the candidate set is known. The moderator has no casting vote. Replay recomputes the selection. Practice rooms created with older versions retain their original voting rules on restart.

| Required action | Time before grace | Penalty at 2,500 test CTSI per seat |
|---|---:|---:|
| Fill lobby | 30 minutes | None |
| Open draw contribution | 2 minutes | 2,500 per missing seat |
| Deal roles or announce victim | 2 minutes | 2,500 from the moderator bond |
| Confirm role or submit night move | 2 minutes | 2,500 per missing player |
| Vote or revote | 3 minutes | 2,500 per missing voter |
| Reveal after elimination | 2 minutes | 2,500 from the eliminated player |
| Submit final audit evidence | 5 minutes outside the round | 2,500 from the moderator bond |

All required actions except lobby registration have a 30-second grace period. Inputs must arrive strictly before the displayed turn deadline. A capped ballot includes the full 30 seconds of grace. A missed required duty costs the full stake unless replay waives it because of an invalid prerequisite or no eligible recipient remains. Once roles are dealt, a timeout enters a separate five-minute evidence review with 30 seconds of grace. This review starts at the expired deadline even if a keeper is late. The moderator can submit the secret directly during that window. Replay checks the deal and all submitted orders and outcomes before allocating penalties. Withholding the audit forfeits the bond. A timeout before the deal needs no secret. Only the affected room stops.

Practice submits elapsed timeouts automatically. On chain anyone can submit a timeout in MetaMask, including after the review deadline. Block timestamps decide acceptance. To exercise a late input, run `node tests/frontend/devnet.mjs 0xYOUR_APPLICATION_ADDRESS --timeout` on a funded disposable devnet. This advances the entire chain's clock by 151 seconds.

## Settlement and monitoring

The lobby lists active rooms in pages of 20. Practice removes the room and its input rows when credits are released. Only balances and reserved room IDs remain. The guest removes the live game after emitting the settlement notice. Its compact receipt holds the notice index, replay digest and challengers. Use **Review a settled match** with the room ID to retrieve and verify the notice through the node. Each eligible seat can challenge once. A challenge never pays twice. The original InputBox inputs and notices remain public. Practice clears seat keys on release. For chain games, the browser checks a settlement notice proof against the application at a finalized Ethereum block. It keeps keys for at least 24 more hours and checks the proof again before cleanup. If a proof or RPC is unavailable, keys remain on the device.

**Wallet activity** tracks the last 40 recorded transactions per application in this browser. An accepted input can still await finality. Keep a node with historical outputs available for replay and voucher proofs.

Run `./start keeper APP --once` on a funded local devnet to report expired turns and reconcile custody against available balances, locked deposits, operator fees and unclaimed vouchers. Omit `--once` for timeout polling only. Run `./start monitor APP` separately for continuous reconciliation. Add `--submit` to send timeout inputs from Anvil account 8. The default is read-only. Pending deposits, direct token transfers and indexer delays can cause temporary discrepancies. Inspect these before relying on the totals.

## Headless tests

Run the default suite from the repository root with Python 3.11+, Node.js 24 and npm. No wallet, Docker service or real tokens are needed.

```sh
./start test
```

The launcher installs Chromium if needed, builds the UI in a temporary directory and runs the game and relay on ports 15173 and 15273. Set `MOONFALL_TEST_PORT` to change the game port. The relay uses that port plus 100.

| Layer | What the tests exercise |
| --- | --- |
| Python rules | Every four-player ballot, two-candidate runoff, five-seat role distribution, supported paid stake and forfeiture subset. The deadline matrix forks an encrypted match before each action and checks the last allowed second, cutoff, late submission, timeout, challenge and duplicate rejection. |
| Python integration | Real SQLite restarts after each command, interleaved rooms, player and operator withdrawals, rejected voucher rollback and ambiguous server errors. A simulated Rollups HTTP service drives the guest dispatch loop. |
| Node | Deployment settings, reservation races and expiry, wallet receipts, node lag, Dave status, archive validation and delayed key cleanup. Wallet tests use controlled RPC responses and the UI's TypeScript modules. |
| Playwright | Four complete matches cover both winners, a dishonest moderator and four consecutive tied ballots. A fifth match uses six independent browser contexts, replaces a disconnected leader, runs concurrent registration and voting, then challenges from all five player seats before settlement. |

For focused runs after setup, use `python3 -m unittest discover` or `node --test tests/frontend/*.test.mjs`. To run a single matrix, use `python3 -m unittest tests.backend.test_matrix.DeadlineMatrix`.

### Load and recovery

- `./start soak` runs five minutes with 24 active rooms per batch. Use `./start soak --seconds 3600 --rooms 64` for an hour. It interleaves encrypted matches, alternates honest and dishonest moderators, challenges every settlement and checks that rooms, sessions and locks clear. It logs input rate, retained receipts, accounting difference and process peak RSS (KiB on Linux) every 30 seconds. The rate includes test data generation and Python execution in memory. It does not measure blockchain throughput. Compact receipts intentionally accumulate to prevent room name reuse.
- `./start test-recovery` starts disposable practice servers on loopback ports. It kills one during a night and another after a payment commits but before the HTTP response. It restores the temporary SQLite journal and checks that retries cannot duplicate a move or payment. The default suite includes this test.
- After [Reproduce a dispute](#reproduce-a-dispute), leave the disposable devnet running and run `./start test-node-recovery 0xAPP dusk-ROOMNUMBER` with the actual room ID from the proof check. This command **restarts the local Docker container** `cartesi-werewolf-example-rollups_node-1`. It requires local Anvil, a settled dispute proof, and no active games. It compares the receipt, accounting and lobby before and after, and validates the proof again. The database and validators stay running.

### Read-only Sepolia integration

Run `./start test-sepolia` to check the network ID, contract code at the Dave factory, InputBox, Portal and token addresses, and CTSI symbol and decimals. The default public RPC can be overridden with `TESTNET_RPC_URL`. No wallet is used.

For application checks, keep the matching local `.moonfall/testnet/latest.json` build manifest and set `TESTNET_OPERATOR`, `TESTNET_APP` and `TESTNET_NODE_URL` in `.env`. Run `./start test-sepolia --require-app` to fail if deployment settings are absent. The checks compare the predicted addresses, template hash, consensus settings and inspected guest configuration. They also check the input scan, lobby size and guest accounting. Use the accounting monitor separately to compare actual custody. The default test suite uses simulated Sepolia responses and never contacts the public chain.

### Disposable blockchain tests

Run `./start deploy devnet` in one terminal. Use the printed application address in a second terminal. These commands use unlocked local Anvil accounts. **The last two game scenarios advance the clock for every room on this chain.** Keep other games on a separate chain.

```sh
./start mock 0xAPP
node tests/frontend/devnet.mjs 0xAPP --honest
node tests/frontend/devnet.mjs 0xAPP
node tests/frontend/devnet.mjs 0xAPP --withheld
node tests/frontend/devnet.mjs 0xAPP --timeout
./start monitor 0xAPP --once
```

The default scenario challenges a false victim announcement. `--withheld` skips the moderator audit and checks the full bond penalty, five equal returns and host fee. `--timeout` matches the late move's successful Ethereum receipt to its rejected Cartesi input and verifies only the absent player loses their stake. Each challenge replays the game. For a conflicting validator claim, follow [Reproduce a dispute](#reproduce-a-dispute).

- `node tests/frontend/wallet-test.mjs` is a separate integration test. Start the local PRT and wallet UI first. This uses six unlocked Anvil accounts through an injected provider. It checks a declined draw opening, a manual retry, manual and delegated role setup, revocation and a fresh unchecked game. Run it on a disposable local chain.

For a separate end-to-end earnings test, start a fresh local PRT instance, fund the test seats and run the wallet UI. Run the following from the repository root. The first command plays an honest match using unlocked Anvil accounts. The browser requests the winning villager's 400 test CTSI and the operator's 600 test CTSI separately.

```sh
node tests/frontend/devnet.mjs 0xAPP --honest
node tests/frontend/wallet-test.mjs --earnings
# While the tournament is open, verify that checking costs no gas
node tests/frontend/wallet-test.mjs --earnings --pending
# After the epoch has a finalized output proof
node tests/frontend/wallet-test.mjs --earnings --claim
```

## Development

- [Game transitions](application/backend/game.py) validate commands against the phase, seat and turn.
- [Registry](application/backend/registry.py) isolates rooms, rejects invalid changes atomically and computes allocations.
- [Replay](application/backend/replay.py) reconstructs play and checks roles, private orders, victims and the winner using the moderator reveal.
- [Rollups adapter](infrastructure/cartesi/rollups.py) uses sender and time metadata, emits notices, and serves JSON reports. The browser sends version 1 commands containing game, action, turn and an optional value.
- [Browser](application/frontend/main.tsx) uses React, Viem and Web Crypto. P-256 ECDH, SHA-256 and AES-GCM bind fixed-length boxes to each game, purpose, player and night.
- [Chat relay](infrastructure/networking/relay.mjs) runs separately from the machine.

```sh
npm run build
# With ./start running, install Chromium once and run the practice test
(npx playwright install chromium && npm test)
```

The practice browser tests use a synthetic microphone. The wallet test uses a local EIP-1193 provider and does not require a wallet extension.
