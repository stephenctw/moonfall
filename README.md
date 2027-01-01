# Moonfall

**Moonfall is a multiplayer Werewolf game built with Python, React and Cartesi Rollups.** Classic seats one wolf, four villagers and a moderator. Pack has nine seats with optional stakes in human rooms. Devnet, Sepolia and Ethereum mainnet send moves through Cartesi’s InputBox to the Python game in the Cartesi Machine.

[Developer quickstart](docs/customizing.md) · [Interactive rules](docs/game-flow.html) · [Printable guide](docs/game-flow.pdf) · [Game map](docs/game-map.png) · [Operations and recovery](docs/operations.md)

[Infrastructure handoff and release gates](docs/handoff.md) · [Local walkthrough recording](docs/handoff.md#walkthrough)

**Paid rooms remain experimental.** The [payout comparison](docs/handoff.md#payout-comparison) checks whether a moderator and other seats can increase their total returns by withholding the audit. Independent review is still needed before paid launch.

## Play Devnet

Use Linux or WSL with Node.js 24, npm, Python 3.11+, flock and Docker with Compose, Buildx and riscv64 emulation. Start Docker, then run

```sh
git clone https://github.com/stephenctw/moonfall.git
cd moonfall
./start devnet
```

Open [Moonfall](http://127.0.0.1:5174/) when Vite is ready. `./start` is equivalent. The old `local` and `demo` commands now start the same stack. The first run downloads dependencies and builds the machine. The Docker Compose project is `moonfall`. The launcher starts Anvil, Rollups contracts, a Dave validator, an ERC-20 mock, the timeout keeper, chat and the UI. It gives the first nine Anvil wallets mock tokens on L1. Their game balances start at zero. No wallet setup is needed for bots. **Use a trusted machine and network.** Docker publishes port 6751 with unlocked development accounts. Keep it firewalled. Never send real assets to development addresses.

Choose **繁體中文** on the landing page or inside **How to play** to switch languages without leaving the room. The guide, Pack lessons, room setup and core player actions support Traditional Chinese. Some wallet prompts, operational messages and developer tools remain in English. Open **How to play → Role practice** to try all six Pack roles with instant feedback. Lessons run locally with no wallet or stake.

Local rebuilds reuse the image when its inputs and saved artifacts still match. Use `MOONFALL_REBUILD=1 ./start` to rebuild. Public deployments always build separately. Ctrl+C stops the stack. Treat local balances and matches as disposable. To attach to a node you already started, run `./start devnet 0xAPPLICATION`. This prepares local L1 wallets and leaves the existing node running on exit. See `.moonfall/devnet.log` for the managed CLI output. For a quick check without Docker, run `./start test`.

For Classic, choose **Play solo** for one human and five bots, **Pass and play** for two people sharing a device and four bots, or **Watch a match** for six bots. Enter your own name before starting solo play, or two distinct names for pass and play. After the random draw, the first available non-moderator seats take the chosen names. Bots skip names already in use. A rematch keeps your names even when the moderator changes. The computer handles setup, victory checks and the final audit. Solo play shows your role automatically. In pass and play, hand over the device before tapping **Show my role**. At night, villagers submit **Noop**, an encrypted order that takes no action. The wolf chooses **Hunt**. During the day cast a public vote. In **Village chat**, bots debate who the wolf might be before voting. Name a living bot during your daytime turn to get a reply. Bots use local dialogue templates, public eliminations and earlier votes. A wolf may claim to have submitted Noop. Repeated accusations can change a bot’s vote before submission. Chat stays in this match.

### Fund a local table

1. Choose solo, pass and play, spectator or either cheating scenario. Enter names when prompted.
2. Review each wallet’s L1 and L2 balances. Enter an amount per underfunded seat. The default is 30,000 mCTSI. Only seats below 2,500 need a new deposit.
3. Choose **Approve Portal**. This authorizes the exact amount on L1. Then choose **Deposit via Portal**. Each click submits one transaction per listed wallet using the local unlocked Anvil accounts.
4. Wait for Cartesi to credit L2, then choose **Enter match**. The pinned balance shows the human seats after the draw, or the table total while watching. The same wallets are shared between local games. Already credited funds carry over.

**Pack** seats eight players and a randomly drawn moderator. Human Pack rooms offer free play or equal stakes. Bot Pack uses the same 2,500 mCTSI stake as bot Classic. Transactions still cost gas. Its role rules follow [凹嗚狼人殺](https://www.youtube.com/watch?v=-mv0JdVGcGI) with a smaller cast and a deterministic way to settle conflicting attacks. Read the [Pack player guide](docs/pack.md) or open **How to play → Pack rules** in the lobby. See [the Pack chart](docs/game-flow.html#p15).

1. Two wolves recognize each other. The **first valid wolf attack in InputBox order** decides the single target, even if the other wolf disagrees. Self and teammate attacks are allowed. In practice the human hunt precedes the bot batch. The Seer privately learns another player’s faction.
2. Only the Witch receives the attack target while she has her antidote. She may save another player, poison another player or pass. Each potion works once per game. She cannot save herself or use both in one night.
3. A Hunter killed by wolves may shoot privately before dawn. Poison blocks the shot. The moderator announces only the final casualties in seat order, or a peaceful night. A voted-out Hunter may also shoot. Every living seat submits an encrypted response in each window, including the ballot response before removal. Inactive seats submit Noops. All private reports have the same size. Message timing may still provide clues.
4. The village wins when both wolves are gone. Wolves win by eliminating all three ordinary villagers or all three special roles (屠邊). Replay verifies the deal, orders, private reports, potions, shots, casualties and result. The round limit is 30 minutes in Pack.

Start a fresh Pack room after upgrading. The new encrypted cards and staged orders are incompatible with the original Pack transcripts.

**Discussion** lasts 15 seconds with bots. Human rooms default to 30 seconds and offer immediate voting, 15, 30 or 60 seconds. For human tables the chat relay gives each living player an equal whole-second slot in seat order within the first two thirds of the window. The remainder is open discussion. The timer uses the relay clock and gives no penalty for silence. Choose 60 seconds for longer speaking turns. The guest rejects early ballots using input time. Revotes open immediately. The first voting window gets at least 90 seconds after discussion if the round could accommodate a ballot before discussion began.

**Catch a cheating moderator** offers two cases. **Announce the wolf** produces an immediate apparent village win. **Announce the wrong villager** substitutes a different villager on the first night. Play continues through the public vote, and any later hunt follows the wolf’s order. Both cases expose the false announcement at audit. Use **Jump to discrepancy** to compare the announcement with the verified order. **Challenge result** submits a player challenge and rechecks the verdict and payouts. Live validator disputes use a separate PRT process.

Each Classic bot-table seat stakes 2,500 mCTSI. Local Anvil accounts sign automatically in these modes, spending test ETH. Block time and deadlines keep advancing while you decide. Keep the tab open until settlement. Leaving discards the in-memory game keys and can lead to a timeout and forfeiture. All bot-table seats share the browser. Bot chat stays in the page. Testnet and mainnet use the human lobby and MetaMask only.

Choose a player avatar or keep your initial. Turn on **Forest wind** for optional ambience. Turn alerts use a separate control.

Open **Developer console** below the replay to inspect InputBox transaction hashes, gas costs in wei, blocks, input indexes, epochs and Cartesi notices. Follow a selected input through the mined receipt and Cartesi status. Match-wide replay, Dave finality and the wallet withdrawal shown below it are separate checks. A match payout credits a balance. Only a withdrawal request creates a voucher. The display hides one-game private keys. Player challenges use the archived settlement notice. Start another match while validators finalize the previous one.

For human multiplayer, connect MetaMask in the same lobby. Enter a public display name when creating or joining a room. Names must be unique within the room, ignoring case. Use 1–20 characters and start with a letter or number. The off-chain reservation signature covers your name, avatar, table settings and optional rematch list. No extra transaction is needed. See [local wallet setup](#local-cartesi-and-metamask).

## Make it your own

Most changes belong in [application/](application/). Start with the [first-change walkthrough](docs/customizing.md) to change a voting window and follow one vote through the system.

| I want to change | Start here |
| --- | --- |
| Turn lengths, grace periods or revotes | [rules.py](application/backend/rules.py) |
| Legal actions and win conditions | [game.py](application/backend/game.py) and [replay.py](application/backend/replay.py) |
| Stakes, rewards and forfeitures | [rewards.py](application/backend/rewards.py) |
| Turn buttons, targets or the game screen | [Controls.tsx](application/frontend/Controls.tsx), [Game.tsx](application/frontend/Game.tsx) and [Village.tsx](application/frontend/Village.tsx) |
| Pack orders and private reports | [pack.py](application/backend/pack.py), [pack.ts](application/frontend/pack.ts) and [PackTurn.tsx](application/frontend/PackTurn.tsx) |
| Room setup, rules and devnet modes | [CreateRoom.tsx](application/frontend/CreateRoom.tsx), [Guide.tsx](application/frontend/Guide.tsx) and [DemoMenu.tsx](application/frontend/DemoMenu.tsx) |
| Colors, typography and layouts | [theme.css](application/frontend/theme.css) |
| The data exchanged with Python | [model.ts](application/frontend/model.ts) and [registry.py](application/backend/registry.py) |

[Infrastructure](infrastructure/) handles the Cartesi input loop, wallets, session keys, token transfers, networking and deployment. Keep the same command and state formats to reuse those pieces. The [test suite](#headless-tests) exercises both layers.

Run commands from the repository root. If you used the previous layout, npm now runs here, Python tests live under `tests.backend`, and the browser scripts live in `tests/frontend/`. The `./start` commands are unchanged.

## Local Cartesi and MetaMask

The one-command launcher already includes the MetaMask lobby. To manage the node, deposits and UI separately, use the commands below and start `./start keeper APP --submit` in another terminal for automatic timeouts. This project pins the PRT-capable CLI 2.0.0-beta.1, SDK 0.12.0-beta.1 and guest tools 0.18.1. The launcher uses the SDK's emulator to avoid conflicts with older host binaries.

```sh
./start deploy devnet
# In another terminal, use the contract address printed by Cartesi
./start mock 0xYOUR_APPLICATION_ADDRESS
./start web 0xYOUR_APPLICATION_ADDRESS
```

Open [the wallet UI](http://127.0.0.1:5174). Use a disposable development wallet with a funded local account for each seat. Configure MetaMask for chain 31337 at http://127.0.0.1:6751/anvil (ETH). Verify the endpoint if another network already uses that chain ID. Inputs go to InputBox. The browser polls the application inspect endpoint for game state and reads DaveConsensus for the result input's finality. A mined transaction can still be rejected by the game. Keep the original tab open or return to the room after the node catches up.

### Deposits, rewards and withdrawals

On a fresh devnet, `./start mock APP` deploys the development token from Anvil account 9 and prepares L1 mock balances for the first nine test accounts. Run it only on this disposable chain. Use `./start mock` without an address to deploy the token alone. Each account can call the local token's faucet once. Reservations remain free. The wallet UI requires a positive available L2 balance to register, including in zero-stake rooms. Zero-stake rooms lock nothing. This onboarding check is in the UI. The guest still accepts zero-stake inputs.

On devnet, Sepolia or mainnet, connect MetaMask and open **Deposit / withdraw** in the pinned L2 balance bar. Check the network and the L1 wallet balance, then enter the amount. Choose **Approve Portal** for the exact allowance and **Deposit via Portal** for the separate transfer. An existing exact allowance skips the first step. Wait for the L2 available balance to update. Locked stakes are shown separately. If the second transaction is declined, review the remaining allowance in your wallet. Only deposits from the pinned ERC-20 Portal for the configured token are credited. Whole tokens can be staked. Fractional units remain withdrawable with 18-decimal precision. Mined inputs can still be rejected. Check the updated rollup balance before retrying.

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
# After registration, set TESTNET_APP and TESTNET_NODE_URL
./start site testnet
```

Keep private keys, seed phrases, signer endpoints and API secrets out of these settings. The operator is public in the machine image. The app address, HTTPS node URL, optional public chain RPC and any custom WSS relay URL are published with the site. MetaMask signs the deployment. Validator and keeper signing remain separate.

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
VITE_RPC_URL=https://YOUR_PUBLIC_ETHEREUM_RPC ./start site testnet 0xAPPLICATION https://YOUR_CARTESI_NODE
```

The command verifies the on-chain contracts, machine hash and inspected guest settings, then prints the static `site/` directory to host over HTTPS. Only publish that directory. All Vite values are public. Use a browser-accessible chain RPC. Waiting rooms, text and voice share the [WebSocket relay](docs/operations.md#separate-the-services). The UI defaults to `wss://<game-host>/chat`. Proxy `/chat/` to the relay or set a separate WSS base in the site build. Public networks use manual wallet signing.

### Waiting rooms, registration and wallet approval

The UI reserves seats on the shared WebSocket relay. Create and join use an off-chain wallet message. Leaving needs no signature. Keep the tab connected or the relay will drop your reservation. No waiting-room action sends an InputBox transaction or locks funds. A room expires after 30 minutes. The first remaining seat leads registration. Use **Quick match** to join the fullest open public table matching your size, stake, fee and discussion duration. If none matches, it creates a room. Once the room fills, every funded player checks the roster and selects **I’m ready**. Changing seats resets these confirmations. The leader then chooses **Start registration**. Each tab compares registration against the confirmed snapshot. If a tab lost the snapshot it asks you to check the terms and addresses again. The relay freezes changes for up to two minutes while waiting for the new game. If a wallet request is declined, wait for the reservation to reopen. Check wallet activity before retrying a pending transaction.

To reserve a table for friends, enter the other five Classic or eight Pack wallet addresses. This restricts admission. The roster and game actions remain public. Quick match uses open tables. Reconnect with the same wallet to see up to five unfinished games, with turns needing attention first. A fresh device needs the encrypted seat backup for private actions. Opt in to turn alerts on each device and keep the tab running. Clicking a notification focuses the game. Check pending wallet transactions before resubmitting a delayed move.

After a final role reveal, registered players can exchange text for two minutes. The moderator can read only. Voice and wolf messages are disabled during this window. Feedback drafts download locally. Review the text before sharing it in a public issue.

Choose **Room and matchmaking language** to tag a new waiting room or restrict Quick match to English or Traditional Chinese. This preference is part of the signed reservation. It has no effect on the rules or on-chain data. **Any** accepts either language. Search, mode and stake filters narrow the visible room list on this page. Quick match uses the creation form for game terms. Once two guests join a host, the waiting room list estimates the remaining wait from elapsed time and current occupancy. Players leaving can change the estimate.

The first registration creates the actual game. Everyone else selects **Register seat**. The UI checks every reserved wallet’s available L2 balance before starting. Use the shortfall prompt to prefill a Portal deposit. Wait for L2 credit after L1 confirmation. The creator registers a public list of wallets. The guest checks each join against that list and the room terms. Each accepted registration locks only that seat’s stake. Funds may change between checks and registration. The relay cannot guarantee attendance or prevent someone creating a different game with the same ID first. Check the roster and terms before signing. The registration timeout returns incomplete room stakes. Gas already spent is unrecoverable. Chat is available after registration. A relay restart drops reservations, while registered games continue independently.



Use **Invite friends** inside a room for a link or QR code. Spectator links show public actions without seat controls or private chat. A localhost address works only on that host. **Rematch with friends** creates a fresh reservation list for the previous wallets. Each wallet chooses again whether to register. Custom clients can still create open games by omitting the roster. A join cannot override an existing roster. **My matches** summarizes observed games for this browser and wallet, including wins, losses, most played roles, moderation without recorded faults and net returns before gas. It lists the most recent 100. Clearing browser storage erases this local history. Open a historical room by ID to recover a missed result.

Enter an optional passphrase in the registration dialog for an encrypted backup download before signing. Keep the file from the successful registration. If a device fails, reopen the room with the same wallet and restore the file using **Back up or restore this seat**. This works for the moderator too. Deadlines keep running. Unpublished private keys cannot be reconstructed from InputBox. A backup excludes wallet and delegated signing keys.

Keep the room open with the correct account selected. After the last player joins, each client requests a signature to open its contribution. The draw selects one of the registered wallets as moderator. That wallet stays responsible for its stake and deadlines. Its browser prepares the encrypted deal, resolves orders and private reports, announces casualties, checks victory after last words and submits the evidence key during audit. The moderator dashboard shows progress and the expected return. There is no manual target selector. A modified client can still submit a false announcement, which replay checks.

Once selected, the moderator can read village messages and listen to public audio. The interface and relay block sending text, voice and wolf messages. The dashboard hides private roles, though the moderator client needs access to resolve orders.

If a turn expires after the deal, a keeper or wallet can submit the timeout. The browser waits for the guest to enter audit before preparing the evidence transaction. A local countdown alone cannot trigger key publication.

When a player receives a valid role, their client requests confirmation. By default, approve each transaction in MetaMask. The client remembers attempted submissions across refreshes. If a request is declined or the chain is slow, check the wallet before using the retry button. An unreadable or unknown role is never auto-confirmed.

Before each seat’s first registration transaction, the dialog offers **Auto-sign this game**, initially unchecked on every network. If you check it, the MetaMask transaction registers a fresh temporary signer for that seat and room. The tab can then sign draw openings, deals, confirmations, night moves, announcements, votes, victory checks and verification. You still choose your moves. Each vote takes one transaction, including on a revote. Timeouts, challenges, revocation and new games always require your wallet. Chat uses a separate off-chain signature.

The temporary key stays in tab memory and is separate from the role key. Reloading returns you to manual signing. **Revoke auto-sign in MetaMask** disables automatic use immediately. The gas return control retains the public-network session key in memory until a successful return or tab reload. Approve the revocation to remove the registered permission in the game, even if you have already refreshed. If declined, the permission remains registered until revoked or the match closes. Closing a match clears all its permissions.

The local Anvil devnet uses `anvil_setBalance` to give each new signer 0.01 test ETH for gas. The player wallet never funds the session. If the local RPC lacks this method, leave auto-sign unchecked. Never share a wallet private key with the application.

Public auto-signing creates a separate ETH gas wallet. Back up its newly generated recovery phrase privately before sending ETH to the displayed address on the selected network. The estimate includes a 50% margin. Prices can change. Moonfall checks the session balance before registration and checks estimated gas again before gameplay transactions. If the tab drops the signer, retry manually and revoke the permission. Unused ETH stays at that address. After settlement or revocation, open **Return unused session ETH** in the original tab. Review the destination and fee. The destination is fixed to your connected player address. Only plain ETH accounts with no pending gas wallet transactions are supported. After a reload, use the separate backup. This feature needs a funded testnet rehearsal before production use.

### Recovering a pending transaction

Moonfall uses browser locks where supported to coordinate automatic actions across tabs. The Wallet activity panel follows speed-ups and cancellations while waiting for the L1 receipt. After a reload, choose **Check replacement** and enter the mined replacement hash. Moonfall checks the sender and nonce before accepting it. If the node cannot find the original after three minutes, you can check for a dropped transaction. Clearing a local warning never cancels a transaction. Check your wallet, the explorer and the current turn first. A delayed transfer could still execute.

### Following a match

Reopening the same tab with the same connected account can restore the active room. The relay’s moderator presence indicator shows a recent connection. It cannot guarantee a timely move. Signed rematch votes are temporary and have no effect on stakes or settlement. Enable sound for turn reminders and keep the tab open.

After a game closes, move the replay slider to an event and open **Share result and replay**. The spectator link points to that exact event on the same deployment. It includes only the room ID, spectator flag and event number. Anyone who can reach the deployment can review the public evidence. Localhost links require the original computer and running game server. Download the transcript for a durable copy before resetting a disposable devnet.

Use **Blockchain activity** to inspect the transcript. A completed audit can reveal roles and decrypted orders in sequence. The earnings estimate uses recent receipts on this browser and the configured CTSI per ETH rate. It excludes deposits, withdrawals and missing receipts. The transactions panel tracks deposits and withdrawals. Check the voucher status before claiming. A submitted transaction may still be waiting for execution, so check its status before retrying.

### Reproduce a dispute

Start a fresh isolated devnet instead of the normal PRT session.

```sh
./start dispute
# After both validators start, in another terminal
./start verify 0xYOUR_APPLICATION_ADDRESS
```

The verifier uses local unlocked Anvil accounts, funds the seats through the Portal, creates a room and submits 32 gameplay inputs including a dishonest announcement, victory check, audit and player challenge. The first tournament covers the initial empty epoch. The script advances the scripted vandal's timeout on Anvil, checks the honest commitment won, copies the public epoch 1 checkpoint from the challenger to the scripted validator, then verifies the game epoch tournament. Both epochs must contain an actual validator match and the honest commitment must win. The verifier checks that Dave finalized the audit input, validates the settlement notice against the application contract, rejects an altered notice and reconciles custody. This takes several minutes and advances the local chain clock. Run it once on a fresh deployment without unrelated games. The devnet node names, validator accounts and port are specific to this CLI configuration. Quit the Cartesi process with q.

A game challenge reruns the deterministic verifier on recorded evidence. It cannot open a Dave tournament by itself. Independent validators dispute conflicting machine commitments at epoch scope. A dispute can delay settlement of later inputs. It does not lock a player's account or prevent another game from progressing. The application emits provisional allocations as notices. Replaying the same program cannot correct a defect in its rules. Future independent validators should compare execution commitments against the deployed machine image.

## Communication

The waiting room publishes display names alongside wallet addresses. Choose a nickname you are comfortable sharing. Names stay outside InputBox, and wallets determine moves, votes and payouts. Participating tabs remember the last 20 starting rosters in session storage for chat and replay. The relay retains the latest 500 registered name and avatar rosters per application under `.moonfall/` for other devices and replay. Addresses appear when a profile is unavailable.

Join chat from a seated browser. Wallet sessions sign a one-use room challenge off-chain. Voice requires an explicit click and microphone permission. Open two browser windows on different seats to try it. Leaving voice, closing chat or switching rooms stops microphone capture.

The loopback WebSocket relay (5274 for wallet rooms) forwards text and 16 kHz mono audio to room members. It has no history store. The relay can read village text and audio. During play the village speaks during voting and discussion. The UI reserves 15 seconds for first-night casualties and voted-out players to give last words before the moderator checks victory. Later night casualties can only listen. In multiplayer Pack rooms, both living wolves can join chat to exchange private encrypted text during the hunt. The relay sees sender, recipient and timing. It cannot decrypt wolf messages using the moderator’s audit key. Keep the relay trusted for routing and metadata privacy. A public deployment needs a WSS proxy. Messages and audio never enter the game journal or blockchain and cannot be challenged. Private conversations and collusion are outside the replay guarantee.

Each seat registers a fresh P-256 public key and commits to a private draw contribution. After the last registration, each seat opens its contribution. The guest checks each commitment and hashes the room ID, addresses, keys and openings in registration order. The result selects one seat as moderator. The order in which openings arrive has no effect. A participant can still refuse to open and lose their deposit.

The deal derives the wolf from the committed moderator secret, room ID and ordered seat addresses and public keys. Replay checks that draw after the moderator reveals the one-game secret. This detects substitution after registration. It assumes independently generated seat keys and cannot prevent a moderator colluding with the other participants or abandoning unfavorable rooms. Roles and night orders use ECDH and AES-GCM. The moderator never needs the players' private keys. Day votes send the candidate address in plaintext. Each living player may vote once per ballot, including for themselves. Accepted choices are final and public in match history. The last vote triggers counting.

### Role privacy after elimination

The board shows **Fallen** until final verification. No eliminated player publishes a private key. The moderator’s browser opens the surviving role boxes locally after each elimination and submits only `continue` or `finish`. In a wallet game the moderator signs this input unless a supported game session handles it. No surviving wolves means a village win. Classic uses parity for the wolf. Pack uses the faction rules above.

The final audit publishes the moderator’s one-game evidence key. Replay opens the deal and night orders, verifies every victory check and penalizes a moderator who ends play prematurely or continues after victory. An interrupted game can also require this evidence to resolve penalties. The moderator can see roles during play. With a single wolf, continued play can imply that a fallen player was a villager. Both modes support optional stakes in human rooms.

## Fees and incentives

Chain balances start at zero. Paid rooms start at 2,500 per seat. All participants post the same amount. Each registration binds the stake and gas allowance to the approved terms. Paid wallet registration requires a recent gas check, a responsive node and sufficient balance. The UI blocks registration if the local fee estimate exceeds one third of the moderator bonus. Unfilled rooms refund in full. Once a room fills, the host earns 4% of each stake at settlement, including timeouts and invalid games. Only the pinned operator can withdraw that profit.

Winners, including fallen teammates, and the moderator earn the same bonus on a verified result. Losing players split the remainder. The table shows returned amounts including the original stake, before gas.

| Return at 2,500 CTSI per seat | Classic | Pack |
| --- | ---: | ---: |
| Total deposits | 15,000 | 22,500 |
| Host fee for the room | 600 | 900 |
| Moderator | 2,800 | 2,650 |
| Each winning player | 2,800 | 2,650 |
| Each losing villager or village special role | 2,200 | 2,275 |
| Each losing wolf | 400 | 1,525 |
| Each other seat if the moderator alone forfeits | 2,880 | 2,700 |

For every stake, the highest verified payout stays below the smallest share after one forfeiture. This ensures that any group including the withholding moderator and excluding at least one seat receives less in total than after a verified win. See [the proof and limits](docs/handoff.md#payout-comparison).

These are provisional game parameters. The UI and Python guest read [pack-economy.json](application/backend/pack-economy.json). Rebuild and redeploy the image and matching frontend together when changing Pack settings. Testnet tokens have no guaranteed value.

The lobby reserves 2.4 million gas per Classic seat and 4.8 million per Pack seat for normal play, public ballots, retries and token transactions. Wallet mode refreshes the RPC gas price every 30 seconds and uses the higher of the entered price and 150% of the quote. The player supplies a CTSI per ETH estimate. The smallest bonus must cover three times the estimated fee. At 1 gwei and 125,000 CTSI per ETH, Classic requires 7,500 CTSI for a 300 CTSI reserve and Pack would require 30,000 CTSI for a 600 CTSI reserve. This exceeds the 20,000 cap, so paid Pack is unavailable at that quote. Actual costs can exceed the estimate. The rollup checks the declared fee and cannot independently price gas or tokens. Testnet tokens have no guaranteed market value.

A confirmed offender receives zero. After the host fee, the remaining participants split the entire net pool equally, including an honest moderator and eliminated players. In Classic, one offender leaves five payments of 2,880. Two offenders leave four payments of 3,600. A missed audit costs the moderator their full stake. Independent violations accumulate once per seat. An invalid Noop order does not excuse a missed vote. An invalid hunt or wrong announcement can excuse later dependent absences. If nobody is eligible for redistributed funds, everyone receives the net deposit. The operator never receives the forfeiture. No penalty reserve accumulates.

Replay checks the deal, orders and victim announcements. A bad deal invalidates dependent duties, so the moderator bears responsibility for failed role delivery. A missing audit prevents verification of the hidden evidence. In that case the moderator bears the penalty. An individual accomplice can gain, but the combined payout of the moderator and accomplices cannot increase relative to a verified finish.

## Turn and round clocks

When you owe an action, a sticky clock shows the local deadline and counts down through grace. Use **Your action** to jump to the controls. The clock and lobby highlight your turn in amber at 60 seconds, pulse red at 30 seconds and pulse faster at 10 seconds. Reduced motion keeps the color and text warnings without animation. The browser tab tracks your earliest pending turn across rooms. Enable **Turn alerts** to hear reminders and receive background notifications where supported.

Each night starts a ten-minute Classic round or a thirty-minute Pack round. Pack reserves time for the encrypted ballot response and its resolution. An elimination always grants the full 150-second moderator victory check, even beyond the round boundary. Each required action gets its own clock. Simultaneous players start together. Submitting removes a player from the waiting list without extending anyone else's deadline. A tied first ballot always opens a revote. If necessary the round extends just enough to allow 90 seconds including grace. Further revotes must fit the round deadline.

**Tied votes.** A 2–1–1 result eliminates the sole leader. A 2–2 split keeps both leaders on the ballot. In a 1–1–1–1 split, the game draws three of the four for the ballot. Everyone still alive votes again, including the player left off the ballot. After three revotes, or when less than 90 seconds remain after a revote, a remaining tie triggers a draw to eliminate one of the tied leaders. The moderator checks the surviving factions. Play continues until the selected game mode’s victory condition is met.

Both draws use the original contributions in registration order, the room, round, draw purpose and tied candidates. The draw is public and predictable once the candidate set is known. The moderator has no casting vote. Replay recomputes the selection. Practice rooms created with older versions retain their original voting rules on restart.

| Required action | Time before grace | Penalty at 2,500 test CTSI per seat |
|---|---:|---:|
| Fill lobby | 30 minutes | None |
| Open draw contribution | 2 minutes | 2,500 per missing seat |
| Deal roles or announce victim | 2 minutes | 2,500 from the moderator bond |
| Confirm role or submit night move | 2 minutes | 2,500 per missing player |
| Vote or revote | 3 minutes | 2,500 per missing voter |
| Check victory after elimination | 2 minutes | 2,500 from the moderator |
| Submit final audit evidence | 5 minutes outside the round | 2,500 from the moderator bond |

All required actions except lobby registration have a 30-second grace period. Inputs must arrive strictly before the displayed turn deadline. A capped ballot includes the full 30 seconds of grace. A missed required duty costs the full stake unless replay waives it because of an invalid prerequisite or no eligible recipient remains. Once roles are dealt, a timeout enters a separate five-minute evidence review with 30 seconds of grace. This review starts at the expired deadline even if a keeper is late. The moderator can submit the secret directly during that window. Replay checks the deal and all submitted orders and outcomes before allocating penalties. Withholding the audit forfeits the bond. A timeout before the deal needs no secret. Only the affected room stops.

The devnet launcher starts a local timeout keeper. On chain anyone can submit a timeout in MetaMask, including after the review deadline. Block timestamps decide acceptance. To exercise a late input, run `node tests/frontend/devnet.mjs 0xYOUR_APPLICATION_ADDRESS --timeout` on a funded disposable devnet. This advances the entire chain's clock by 151 seconds.

## Following a game

The clock uses elapsed time between server or chain samples. Changing the phone clock does not change the countdown. Returning to a background tab or changing networks triggers a refresh. A stale clock warning means the displayed time is an estimate. The guest uses input timestamps for deadlines. Reconnecting cannot extend a turn.

After settlement, **Voting breakdown** groups public votes by turn, including runoffs. Choose **Jump to last ballot** to see that point in the replay. **My matches** tracks local records for the connected wallet and deployment. The win rate counts verified player wins and losses. Moderating and interrupted games do not enter the denominator.

Open **Game statistics and hosting costs** on a wallet site to see the guest's cumulative counters. Seat returns include stakes. The host figure is gross fee revenue even after withdrawals. Enter cumulative operating costs in whole tokens to estimate net earnings. **Analyze gas sample** reads a local JSON file generated by `./start metrics APP ROOM [ROOM ...] > gas.json`. The selected rooms represent a sample. The UI sums the supplied file locally without uploading it. See [operations](docs/operations.md) for measurement limits.

The statistics query requires the matching guest build. An older deployment can continue serving its existing games without providing these counters. Use a fresh devnet build when trying the updated backend.

## Settlement and monitoring

The lobby lists active rooms in pages of 20. The guest removes the live game after emitting the settlement notice. Its compact receipt holds the notice index, replay digest and challengers. Use **Review a settled match** with the room ID to retrieve and verify the notice through the node. Each eligible seat can challenge once. A challenge never pays twice. The original InputBox inputs and notices remain public. Local bot games discard their in-memory keys when the tab closes or the player returns to the lobby. For wallet games, the browser checks a settlement notice proof against the application at a finalized Ethereum block. It keeps keys for at least 24 more hours and checks the proof again before cleanup. If a proof or RPC is unavailable, keys remain on the device.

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
| Pack multiplayer | Nine isolated browser sessions join a practice table. The test checks private wolf messages, conflicting attacks, a disconnected moderator, the Seer, Witch and Hunter, the vote, the host fee and a separate Python replay. |
| Site builds | Mobile browser smoke tests compile both public profiles with placeholder addresses and intercept external requests. The devnet verifier accepts a valid Pack transcript and rejects a modified payout and a cross-origin request. |

For measured gas and completion across selected rooms, see [the rehearsal checklist](docs/operations.md#mainnet-rehearsal-and-evidence).

Use `./start devnet --test` to start a fresh devnet, run a paid nine-seat transcript with local Anvil accounts, bot games and wallet tests, then stop it. Use `./start devnet --test-wallet` for manual funding, six wallet registrations, reload recovery and delegated signing. Use `./start devnet --test-portal` for the wallet and bot deposit flows and a paid Pack challenge. Only automated fixtures such as `./start mock APP --fixture` bypass the interactive funding screen. Use `./start devnet --test-pack` for just the paid Pack transcript, replay challenge and payout checks. Use `./start devnet --test-dispute` for the separate conflicting-validator test. The weekly workflow runs the complete devnet suite, the dispute rehearsal and the separate withdrawal lifecycle on isolated hosts. Run `./start test-devnet` against a running local game for seven concurrent games including Pack covering all five bot modes, both cheating cases, a missed deadline, encrypted turns, chat, challenges and real receipts. Allow several minutes for Cartesi execution.

For focused runs after setup, use `python3 -m unittest discover` or `node --test tests/frontend/*.test.mjs`. To run a single matrix, use `python3 -m unittest tests.backend.test_matrix.DeadlineMatrix`.

### Load and recovery

- `./start soak` runs five minutes with 24 active rooms per batch. Use `./start soak --seconds 3600 --rooms 64` for an hour. It interleaves encrypted matches, alternates honest and dishonest moderators, challenges every settlement and checks that rooms, sessions and locks clear. It logs input rate, retained receipts, accounting difference and process peak RSS (KiB on Linux) every 30 seconds. The rate includes test data generation and Python execution in memory. It does not measure blockchain throughput. Compact receipts intentionally accumulate to prevent room name reuse.
- `./start test-recovery` starts disposable practice servers on loopback ports. It kills one during a night and another after a payment commits but before the HTTP response. It restores the temporary SQLite journal and checks that retries cannot duplicate a move or payment. The default suite includes this test.
- After [Reproduce a dispute](#reproduce-a-dispute), leave the disposable devnet running and run `./start test-node-recovery 0xAPP dusk-ROOMNUMBER` with the actual room ID from the proof check. This command **restarts the local Docker container** `moonfall-rollups_node-1`. It requires local Anvil, a settled dispute proof, and no active games. It compares the receipt, accounting and lobby before and after, and validates the proof again. The database and validators stay running.

### Read-only Sepolia integration

Run `./start test-sepolia` to check the network ID, contract code at the Dave factory, InputBox, Portal and token addresses, and CTSI symbol and decimals. The default public RPC can be overridden with `TESTNET_RPC_URL`. No wallet is used.

For application checks, keep the matching local `.moonfall/testnet/latest.json` build manifest and set `TESTNET_OPERATOR`, `TESTNET_APP` and `TESTNET_NODE_URL` in `.env`. Run `./start test-sepolia --require-app` to fail if deployment settings are absent. The checks compare the predicted addresses, template hash, consensus settings and inspected guest configuration. They also check the input scan, lobby size and guest accounting. Use the accounting monitor separately to compare actual custody. The default test suite uses simulated Sepolia responses and never contacts the public chain.

### Disposable blockchain tests

Run `./start deploy devnet` in one terminal. Use the printed application address in a second terminal. These commands use unlocked local Anvil accounts. **The last two game scenarios advance the clock for every room on this chain.** Keep other games on a separate chain.

```sh
./start mock 0xAPP --fixture
node tests/frontend/devnet.mjs 0xAPP --honest
node tests/frontend/devnet.mjs 0xAPP
node tests/frontend/devnet.mjs 0xAPP --withheld
node tests/frontend/devnet.mjs 0xAPP --timeout
./start monitor 0xAPP --once
```

The default scenario challenges a false victim announcement. `--withheld` skips the moderator audit and checks the full bond penalty, five equal returns and host fee. `--timeout` matches the late move's successful Ethereum receipt to its rejected Cartesi input and verifies only the absent player loses their stake. Each challenge replays the game. For a conflicting validator claim, follow [Reproduce a dispute](#reproduce-a-dispute).

- `./start test-wallet` is a separate integration test. Start the local PRT and wallet UI first. This uses six unlocked Anvil accounts through an injected provider. It checks a declined draw opening, a manual retry, manual and delegated role setup, revocation and a fresh unchecked game. Run it on a disposable local chain.

For a separate end-to-end earnings test, start a fresh local PRT instance, fund the test seats and run the wallet UI. Run the following from the repository root. The first command plays an honest match using unlocked Anvil accounts. The browser requests the winning villager's 400 test CTSI and the operator's 600 test CTSI separately.

```sh
node tests/frontend/devnet.mjs 0xAPP --honest
node tests/frontend/wallet-test.mjs --earnings
# While the tournament is open, verify that checking costs no gas
node tests/frontend/wallet-test.mjs --earnings --pending
# After the epoch has a finalized output proof
node tests/frontend/wallet-test.mjs --earnings --claim
```

## Reproduce a result without a wallet

In local practice or the devnet development server, choose **Verify independently → Run local replay**. This checks the closed transcript and payouts in Python with no wallet request. A successful check means the replay agrees with the reported verdict, which may itself describe a violation. The verifier uses the same rules as the guest. It cannot establish L1 finality.

On a public site, **Recheck notice digest** fetches the notice again and compares the archived bytes and digest from the configured node. For an independent rules check, use the downloaded file and the command below. Public builds provide no Python endpoint.

**Blockchain activity → Live Dave tournament** reads the tournament for the currently sealed epoch when it contains the settlement input. The panel shows the match count and recent commitment events over at most 1,000 blocks. It refreshes every 15 seconds while open. Older events can fall outside this window. A game challenge and a validator dispute are distinct events.


Open a closed table, choose **Walk through the audit**, then **Verify independently** and download the transcript. Use the same rules revision as the deployed game. The first command below uses the downloaded JSON offline. The second reads a running local devnet and writes a new file. On another node supply both its application address and base URL.

```sh
./start verify-match my-room.json
./start verify-match my-room --save saved-room.json
./start verify-match my-room --app 0xAPP --node https://YOUR-NODE
./start verify-match saved-room.json --digest EXPECTED_SHA256
```

The verifier recomputes the verdict and payouts using the Python game rules. An invalid moderator report can be a successful verification when the recorded penalty matches the evidence. A timeout without evidence can establish missed duties only. A standalone file checks internal consistency. Compare its digest against an independently trusted settlement to establish provenance. Neither a download nor a successful local replay proves L1 finality.

Run `./start devnet --test-dispute` on a clean local stack to see conflicting validators, the honest commitment, independent replay, L1 settlement proof validation and rejection of altered proof bytes. Run `./start devnet --test-lifecycle` separately to test the manual Portal flow, a paid game, player and operator vouchers, duplicate claim prevention and custody reconciliation.

## Development

- [Game transitions](application/backend/game.py) validate commands against the phase, seat and turn.
- [Registry](application/backend/registry.py) isolates rooms, rejects invalid changes atomically and computes allocations.
- [Replay](application/backend/replay.py) reconstructs play and checks roles, private orders, victims and the winner using the moderator reveal.
- [Rollups adapter](infrastructure/cartesi/rollups.py) uses sender and time metadata, emits notices, and serves JSON reports. The browser sends version 1 commands containing game, action, turn and an optional value.
- [Browser](application/frontend/main.tsx) uses React, Viem and Web Crypto. P-256 ECDH, SHA-256 and AES-GCM bind fixed-length boxes to each game, purpose, player and night.
- [Chat relay](infrastructure/networking/relay.mjs) runs separately from the machine.

```sh
npm run build
# With ./start devnet running in another terminal
./start test-devnet
```

The default suite uses a separate Python test server. Its browser tests use a synthetic microphone. The wallet test uses a local EIP-1193 provider and does not require a wallet extension.
