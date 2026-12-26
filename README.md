# Moonfall · Cartesi Werewolf

Six seats, one wolf, four villagers and a human moderator. Play in one browser or run a local Cartesi chain with MetaMask and Dave validators. Practice uses credits. The local chain supports an ERC-20 test token, Portal deposits and finalized voucher withdrawals. The Sepolia build pins the published testnet CTSI contract. Mainnet is unsupported.

## Start a practice game

With Python 3.11+, Node.js 24 and npm installed, run

```sh
./start
```

Open [the village](http://127.0.0.1:5173). The first start downloads dependencies. Python needs the cryptography package or venv and pip to install it. Docker and a wallet are optional for practice. Stop with Ctrl+C. Practice replays accepted actions, their original timestamps and settlements from `.moonfall.sqlite3` on restart. It has no InputBox. Keep the journal private. Deadlines continue during downtime.

1. Enter a short room name, leave the deposit free, and create the room. The creator moderates.
2. Use the suggested **Switch to** button to seat the other five people. Each seat must click **Join room**.
3. Switch to the moderator to trigger the automatic deal, then switch through the five player seats. Each active seat decrypts and confirms its role automatically. For a group on one computer, keep other players away from the screen when checking roles.
4. At night every villager sleeps and the wolf selects a victim. The moderator sees the wolf's selection and announces a victim. Change the selection to demonstrate misconduct.
5. Switch to the fallen player and reveal the role. Survivors select **Seal vote**, then each selects **Open vote** after all commitments arrive. Ties restrict the next vote to tied candidates. The village wins by eliminating the wolf. The wolf wins at parity.
6. The moderator runs verification. Review the history, rerun verification as a player, and release the test credits once. Open **All rooms** to start another game at any point.

Practice seats can impersonate each other by design. Each browser stores separate ephemeral game keys in local storage. Use **Back up or restore this seat** before leaving the original browser. A passphrase protects the game key file. Store both separately. InputBox replay reconstructs submitted actions and published evidence. It cannot recover a private key that has never been submitted. The published reveal keys belong only to this game. Never use a wallet key for a game key.

## Local Cartesi and MetaMask

Use Docker with Compose, Buildx and Linux riscv64 emulation. This project pins the PRT-capable CLI 2.0.0-beta.1, SDK 0.12.0-beta.1 and guest tools 0.18.1. The launcher uses the SDK's emulator to avoid conflicts with older host binaries.

```sh
./start prt
# In another terminal, use the contract address printed by Cartesi
./start mock 0xYOUR_APPLICATION_ADDRESS
./start web 0xYOUR_APPLICATION_ADDRESS
```

Open [the wallet UI](http://127.0.0.1:5174). Use a disposable development wallet with a funded local account for each seat. Configure MetaMask for chain 31337 at http://127.0.0.1:6751/anvil (ETH). Verify the endpoint if another network already uses that chain ID. Inputs go to InputBox. The browser polls the application inspect endpoint for game state and reads DaveConsensus for the result input's finality. A mined transaction can still be rejected by the game. Keep the original tab open or return to the room after the node catches up.

### Deposits, rewards and withdrawals

On a fresh devnet, `./start mock APP` deploys the development token from Anvil account 9 and funds the first six test accounts through the Portal. Run it only on this disposable chain. Use `./start mock` without an address to deploy the token alone. Each account can call the local token's faucet once. Free games require no deposit.

In the lobby, open **Test CTSI**. **Approve and deposit** requests an exact allowance followed by the Portal transaction. If the second transaction is declined, review the remaining allowance in your wallet. Only deposits from the pinned ERC-20 Portal for the configured token are credited. Whole tokens can be staked. Fractional units remain withdrawable with 18-decimal precision. Mined inputs can still be rejected. Check the updated rollup balance before retrying.

Joining locks the stake. The creator locks five stakes. Settlement returns the allocation to each seat's own provisional balance once. Winners may play again or **Request withdrawal** for any available amount, including just their winnings. Each request debits the sender and emits an ERC-20 transfer voucher addressed to that sender. **Check and claim** verifies the output against the recorded recipient and amount, waits for a proof and simulates execution. Retry the check after Dave accepts the epoch. Execution may be relayed by anyone and can pay only the voucher's fixed recipient once.

The 4% verified-game fee accrues in a separate ledger. Only the wallet pinned in the guest image can sign **Request profit withdrawal**. The input cannot specify a beneficiary or delegate, and profit cannot cover stakes. The local fixture uses Anvil account 9. There is no key rotation or administrative sweep. For a multisig, submit the InputBox call from the multisig itself. The current MetaMask UI expects a directly connected account.

### Sepolia build and hosting

The [Cartesi token package](https://unpkg.com/@cartesi/token@1.9.0/deployments/sepolia/CartesiToken.json) identifies [Sepolia CTSI](https://sepolia.etherscan.io/token/0xdfC2e94264261a1F9d2a754Cf20055Bc6287AE5b) on chain 11155111. The Portal is `0x42a32b3bb9d7bb2c804d5a4341a202cf7d385f35`. The operator address and public application deployment are still pending. Use only test tokens. A deployment needs a Cartesi node, validators, an HTTPS proxy for inspect and JSON-RPC, and a static site host. Configure the node's CORS policy for the site origin and rate-limit public endpoints. Keep administrative endpoints private.

```sh
# Build only. Supply the intended deployer's public fee wallet.
./start sepolia-build 0xOPERATOR
# After deploying and verifying that image on Sepolia
VITE_RPC_URL=https://YOUR_SEPOLIA_RPC ./start sepolia-ui 0xAPPLICATION https://YOUR_CARTESI_NODE
```

The machine image pins the supplied public address. Verify it before deploying. It is not inferred from whichever account calls a deployment factory. The commands do not publish anything. Serve `frontend/dist` over HTTPS after the Sepolia build. Local builds replace that directory. Vite configuration is public. Keep private keys and secrets out of it. Use manual MetaMask signing on Sepolia. Optional chat requires `VITE_CHAT_URL=wss://...` at build time and a reverse proxy to the loopback relay. Start the relay with `CHAT_ORIGIN`, `VITE_NODE_URL` and `VITE_APP` set to the HTTPS site origin, HTTPS node base URL and application address respectively.

### Role setup and wallet approval

Keep the room open with the correct account selected. After the last player joins, the moderator's client prepares the encrypted deal. When a player receives a valid wolf or villager role, their client requests confirmation. By default, approve each transaction in MetaMask. The client remembers attempted submissions across refreshes. If a request is declined or the chain is slow, check the wallet before using the retry button. An unreadable or unknown role is never auto-confirmed.

**Auto-sign this game** starts unchecked for every create or join. If you check it, the MetaMask transaction registers a fresh temporary signer for that seat and room. The tab can then sign deals, confirmations, night moves, announcements, votes, reveals and verification. You still choose your moves and when to reveal. Timeouts, challenges, revocation and new games always require your wallet. Chat uses a separate off-chain signature.

The temporary key stays in tab memory and is separate from the role key. Reloading returns you to manual signing. **Revoke auto-sign in MetaMask** discards the tab key immediately. Approve the revocation to remove the registered permission in the game, even if you have already refreshed. If declined, the permission remains registered until revoked or the match closes. Closing a match clears all its permissions.

This option is for the local Anvil devnet. It uses `anvil_setBalance` to give each new signer 0.01 test ETH for gas. The player wallet never funds the session. If the local RPC lacks this method, leave auto-sign unchecked. Never share a wallet private key with the application.

### Reproduce a dispute

Start a fresh isolated devnet instead of the normal PRT session.

```sh
./start dispute
# After both validators start, in another terminal
./start verify 0xYOUR_APPLICATION_ADDRESS
```

The verifier uses local unlocked Anvil accounts, funds the seats through the Portal, creates a room and submits 30 gameplay inputs including a dishonest kill, reveal, audit and player challenge. The first tournament covers the initial empty epoch. The script advances the scripted vandal's timeout on Anvil, checks the honest commitment won, copies the public epoch 1 checkpoint from the challenger to the scripted validator, then verifies the game epoch tournament. This takes several minutes and advances the local chain clock. Run it once on a fresh deployment without unrelated games. The devnet node names, validator accounts and port are specific to this CLI configuration. Quit the Cartesi process with q.

A game challenge reruns the deterministic verifier on recorded evidence. It cannot open a Dave tournament by itself. Independent validators dispute conflicting machine commitments at epoch scope. A dispute can delay settlement of later inputs. It does not lock a player's account or prevent another game from progressing. The application emits provisional allocations as notices. Replaying the same program cannot correct a defect in its rules. Future independent validators should compare execution commitments against the deployed machine image.

## Communication

Join chat from a seated browser. Wallet sessions sign a one-use room challenge off-chain. Voice requires an explicit click and microphone permission. Open two browser windows on different seats to try it. Leaving voice, closing chat or switching rooms stops microphone capture.

The loopback WebSocket relay (5273 for practice, 5274 for wallet rooms) forwards text and 16 kHz mono audio to room members. It has no history store. The relay can read messages and audio. This is a local demo without end-to-end encryption or remote access. Messages and audio never enter the game journal or blockchain and cannot be challenged. Private conversations and collusion are outside the replay guarantee.

The moderator registers a P-256 public key before other seats join. The deal derives the wolf from the committed moderator secret, room ID and ordered seat addresses and public keys. Replay checks that draw after the moderator reveals the one-game secret. This detects substitution after registration. It assumes independently generated seat keys and cannot prevent a moderator colluding with the last registrant or abandoning unfavorable rooms. Roles and night orders use ECDH and AES-GCM. The moderator never needs the players' private keys. Day votes use salted SHA-256 commitments bound to the room, voter and ballot turn. After everyone commits, individual votes become public as they open.

## Fees and incentives

Practice starts each seat with 100,000 credits. Chain balances start at zero. A paid seat starts at 2,500, with a moderator bond of five seats. The losing team funds a pool of one seat. For a verified game, 84% goes to winners, 12% to the moderator and 4% to a separate deployer ledger. This ledger models hosting revenue. Whether it covers server expenses depends on volume and costs.

| Outcome at 2,500 test CTSI | Change before gas |
|---|---:|
| Each winning villager, including eliminated villagers | +525 |
| Winning wolf | +2,100 |
| Each losing villager | −625 |
| Losing wolf | −2,500 |
| Honest moderator | +300 |
| Server operator | +100 |

The lobby reserves 2.4 million gas per seat for normal play, sealed ballots, retries and token transactions. Wallet mode refreshes the RPC gas price every 30 seconds and uses the higher of the entered price and 150% of the quote. The player supplies a CTSI per ETH estimate. The smallest bonus must cover three times the estimated fee. At 1 gwei and 125,000 CTSI per ETH, the 300 CTSI reserve requires a 7,500 CTSI stake. The fee estimate is a budget, not a guarantee. The rollup checks the declared fee and cannot independently price gas or tokens. Testnet tokens have no guaranteed market value.

A dishonest moderator forfeits the entire bond. An invalid night order forfeits the offending player's stake. Review takes precedence over timeout penalties when earlier misconduct is proven. A corrupt role distribution implicates the moderator and cancels player penalties based on those roles. Eligible seats split penalties. If every player is implicated and there are no eligible recipients, forfeitures are returned. Invalid and interrupted matches generate no hosting revenue.

## Turn and round clocks

When you owe an action, a sticky clock shows the local deadline and counts down through grace. Use **Your action** to jump to the controls. The clock and lobby highlight your turn in amber at 60 seconds, pulse red at 30 seconds and pulse faster at 10 seconds. Reduced motion keeps the color and text warnings without animation. The browser tab tracks your earliest pending turn across rooms.

Each night starts a ten-minute round covering night orders, the moderator's announcement, eliminations, reveals, voting and revotes. Each required action gets its own clock. Simultaneous players start together. Submitting removes a player from the waiting list without extending anyone else's deadline. A tied vote resets the ballot clock and preserves the round deadline. A fourth tied ballot sends play to review before any refund.

| Required action | Time before grace | Penalty at 2,500 test CTSI per seat |
|---|---:|---:|
| Fill lobby | 30 minutes | None |
| Deal roles or announce victim | 2 minutes | 2,500 from the moderator bond |
| Confirm role or submit night move | 2 minutes | 625 per missing player |
| Seal vote or revote | 3 minutes | 625 per missing voter |
| Open vote | 1 minute | 2,500 per missing opening |
| Reveal after elimination | 2 minutes | 2,500 from the eliminated player |
| Submit final audit evidence | 5 minutes outside the round | 12,500 from the moderator bond |

All required actions except lobby registration have a 30-second grace period. Inputs must arrive strictly before the earlier of the end of grace and the round deadline. A shortened turn and an entirely silent simultaneous turn carry no absence penalty. Proven misconduct still applies. Once roles are dealt, a timeout enters a separate five-minute evidence review with 30 seconds of grace. The moderator must reveal the original game secret. Replay checks the deal and all submitted orders and outcomes before allocating penalties. Withholding the audit forfeits the bond. A timeout before the deal needs no secret. Only the affected room stops.

Practice submits elapsed timeouts automatically. On chain anyone can submit a timeout in MetaMask, including after the review deadline. Block timestamps decide acceptance. To exercise a late input, run `node frontend/devnet.mjs 0xYOUR_APPLICATION_ADDRESS --timeout` on a funded disposable devnet. This advances the entire chain's clock by 151 seconds.

## Headless tests

Run `./start test` from the repository root with practice mode stopped. This runs Python discovery, builds the UI, installs the Playwright Chromium shell if needed, starts temporary practice and chat servers on ports 5173 and 5273, and closes them after the tests. No wallet or Docker service is needed.

- `python3 -m unittest discover` runs only the Python suite. It covers all four-player ballots, all two-candidate runoffs, night participation subsets, role and victim manipulation, timing, challenges, concurrent rooms, and Rollups input handling.
- Three browser matches cover both winners and a dishonest moderator. Each uses automatic role setup, challenges by two players, and a check that settlement pays out only once.
- `node frontend/wallet-test.mjs` is a separate integration test. Start the local PRT and wallet UI first. This uses six unlocked Anvil accounts through an injected provider. It checks a declined deal, a manual retry, four wallet confirmations, one delegated confirmation, revocation and a fresh unchecked game. Run it on a disposable local chain.

For a separate end-to-end earnings test, start a fresh local PRT instance, fund the test seats and run the wallet UI. Run the following from the repository root. The first command plays an honest match using unlocked Anvil accounts. The browser requests the winning villager's 525 test CTSI and the operator's 100 test CTSI separately.

```sh
node frontend/devnet.mjs 0xAPP --honest
node frontend/wallet-test.mjs --earnings
# After the epoch has a finalized output proof
node frontend/wallet-test.mjs --earnings --claim
```

## Development

- [Game transitions](backend/game.py) validate commands against the phase, seat and turn.
- [Registry](backend/registry.py) isolates rooms, rejects invalid changes atomically and computes allocations.
- [Replay](backend/replay.py) reconstructs play and checks roles, private orders, victims and the winner using the moderator reveal.
- [Rollups adapter](backend/rollups.py) uses sender and time metadata, emits notices, and serves JSON reports. The browser sends version 1 commands containing game, action, turn and an optional value.
- [Browser](frontend/src/main.tsx) uses React, Viem and Web Crypto. P-256 ECDH, SHA-256 and AES-GCM bind fixed-length boxes to each game, purpose, player and night.
- [Chat relay](frontend/relay.mjs) runs separately from the machine.

```sh
npm run build --prefix frontend
# With ./start running, install Chromium once and run the practice test
(cd frontend && npx playwright install chromium && npm test)
```

The practice browser tests use a synthetic microphone. The wallet test uses a local EIP-1193 provider and does not require a wallet extension.

## Earlier example

The original `werewolf/`, `frontend-console/`, `common-contracts/`, `deployments/` and root Compose files are retained for reference. The new launcher uses `backend/`, `frontend/`, the root Dockerfile and Cartesi TOML files. Only the new Python backend enters the guest image.
