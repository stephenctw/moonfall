# Moonfall operations and recovery

Start with the [deployment instructions](../README.md#deploy-to-devnet-testnet-or-mainnet). Use a disposable local chain first. Sepolia and mainnet configurations depend on beta Cartesi components. Treat mainnet as experimental.

## Separate the services

- Serve only the generated site directory. The operator wallet signs the initial deployment and profit requests. Keep validator and keeper credentials separate.
- Run one shared WebSocket relay per deployment with Node.js 24. Deploy the frontend and relay from the same revision. Both sign the table settings, display name, avatar and optional invite list together. The relay imports `names.ts` alongside `waiting.mjs`. Use the same application address spelling as the player site. Configure a reverse proxy for WSS upgrades on the relay paths, including `/waiting` and `/profiles/<room>`. Limit concurrent connections and messages at the proxy. Run this on the relay host after installing dependencies with Node 24.

```sh
CHAT_ORIGIN=https://YOUR_SITE VITE_NODE_URL=https://YOUR_NODE VITE_APP=0xAPPLICATION node infrastructure/networking/relay.mjs
```

The relay listens on loopback port 5274 in wallet mode. The UI connects to `wss://<game-host>/chat` by default. Proxy WebSocket upgrades on `/chat/*` and strip the `/chat` prefix. This maps `/chat/waiting` to `/waiting` and `/chat/<room>/<address>` to `/<room>/<address>`. Use the exact HTTPS site origin for `CHAT_ORIGIN`. For example, add this handler inside the game's Caddy site block.

```caddyfile
handle_path /chat/* {
    reverse_proxy 127.0.0.1:5274
}
```

If the site host only serves static assets, set `TESTNET_CHAT_URL` or `MAINNET_CHAT_URL` to a separately hosted public WSS base at build time. Players never enter a relay address. Devnet bot matches use in-memory chat and need no relay. Human rooms on all three networks require the relay for reservations.

The relay verifies wallet messages. Reservations are ephemeral and public. Restarting it clears reservations. Preserve `.moonfall/profiles-<app>.json` for the last 500 registered public rosters. These files contain wallet aliases and avatars. Exclude them from public site builds and publish the retention policy to players. Existing on-chain rooms, balances and withdrawals survive. Only the guest accepts registrations. A reservation cannot guarantee a seat, and someone can register directly through InputBox. Full reservations can still lead to an incomplete registration if someone leaves after kickoff.

- Expose only the intended read methods on the public node. The UI needs inspect, `cartesi_getApplication`, `cartesi_getInput` and `cartesi_getOutput`. Keep administration and signer RPCs private. Configure CORS for the player site and retain output history.
- Run the keeper and monitor independently. A slow historical scan must never stall the next timeout poll. For Sepolia, export the following in each service environment. Use chain 1 only on a reviewed mainnet deployment.

```sh
export VITE_CHAIN_ID=11155111
export VITE_NODE_URL=https://YOUR_NODE
export VITE_RPC_URL=https://YOUR_RPC
./start monitor 0xAPPLICATION --once
```

Run `./start monitor 0xAPPLICATION` continuously to compare custody and liabilities every minute. Run `./start keeper 0xAPPLICATION` separately to report due timeouts every six seconds. Submission requires explicit `--submit`, a dedicated `KEEPER_ACCOUNT` and a private, access-controlled `KEEPER_RPC` signer on the correct network. Set gas limits and funding alerts on that signer. Never expose it to browsers.

The monitor caches executed outputs observed at a finalized block under `.moonfall/claims-*.json`. Move the relevant cache aside for a full rescan. Reconcile after pending inputs and node lag clear. Investigate direct token transfers, unsupported assets and any discrepancy before encouraging further deposits. The UI credits supported CTSI sent through the configured Portal. There is no general sweep for stray transfers.

## Launch and restore checklist

1. Archive the exact source revision, SDK and emulator versions, machine snapshot, SHA256SUMS, manifest, site deployment metadata and application deployment block. Keep independent copies. Verify the checksum against a trusted copy and the template hash against the chain.
2. Prepare funded, independently operated PRT validators and matching Rollups Node services before signing. Verify the connected chain, application, InputBox and Dave addresses. Use the [registration command](../README.md#3-register-the-machine-and-run-validators) on every validator. Configure service startup and monitoring on the host. Registration alone does not run a validator.
3. On a clean recovery host, restore the original snapshot, register against the same application, then sync from the deployment block using an RPC with historical access. Retain the old host until the new one catches up. Compare processed input counts, balances, locked stakes, withdrawal indices, the latest settlement notice and finalized outputs. Validate a sample proof. No player role key or operator signing secret is required to replay public inputs.
4. Before enabling paid play, test a restore, a conflicting claim on isolated devnet, overlapping games, a missing audit, and both kinds of voucher claim. Exercise expected load and keep guest memory headroom. Room receipts, balances and withdrawal records still grow over time. The 256 MiB guest is not capacity-certified.
5. Monitor the latest Ethereum block, input scan height, execution backlog, validator health and available ETH. Input scan lag is a warning signal, not proof that the node's execution or inspection response is correct. If a node fails, route the public API to a synchronized independent node for the same deployment. Continue processing existing games. Stop advertising new paid matches until the discrepancy is resolved.
6. The game can credit a provisional balance before an L1 claim. With no sentries, staging starts after a tournament result is staged. At 12 seconds per block, 30 Sepolia blocks take about six minutes and 7,200 mainnet blocks about a day. Tournament, proof and transaction delays are additional. Retry the same voucher after finalization. This configuration has no emergency withdrawal drive.

## Trust and incentives

Replay verifies the registered deal and gameplay. It cannot distinguish people sharing wallets, enforce speech rules, or prove private collusion. A moderator who withholds the audit loses their stake, but this can still benefit a losing accomplice. The equal stake and 4% fee remain in effect. The guest checks signed stake terms and declared gas budgets. Wallet gas quotes and the user-supplied CTSI conversion are estimates. Budget for retries, approvals, deposits and withdrawals.

Keep encrypted backups of private seat keys. Unpublished keys cannot be recovered from InputBox. Publishing audit evidence makes historical orders readable. A player challenge reruns the deployed rules and records agreement once. If two nodes disagree, preserve their input indices, application addresses, notice bytes and proofs, then compare against independent execution. A player challenge cannot open a PRT tournament, fix a shared rules bug or pay twice.

## Mainnet rehearsal and evidence

Keep public deployment separate from local tests. A mainnet frontend build alone does not create an application, fund a signer, operate a validator or publish a site. Run these checks before a public launch.

| Check | Evidence to retain |
| --- | --- |
| Guest and frontend | Source revision, image hash, frontend build, operator and token addresses, checksums and deployment block |
| Independent review | Findings and fixes for replay, timeouts, encrypted role delivery, custody, withdrawals, relay, recovery and frontend signing |
| Human rehearsal | Six different people and devices, complete and interrupted rooms, rematch, a moderator recovering from an encrypted backup and a spectator without chat access |
| Validator rehearsal | Two independent operators, proof of matching execution, a conflicting local claim resolved by Dave, alert routing and recovery logs |
| Service rehearsal | HTTPS site and read API, WSS upgrades for chat, profiles and reservations, keeper and monitor health, separate wallets and signer access controls |
| Economic review | Verified finishes, interruptions, forfeitures, per-seat gas including failed submissions, operator costs, and proof and claim latency |
| Launch decision | Record independent legal and security review, outstanding risks, owner and go/no-go decision for the intended audience |

Run `./start devnet --test` and `./start devnet --test-dispute` separately. For a manual rehearsal use `./start` so the node stays available. Record every room ID before play, including rooms which never fill. Use a fixed cohort to avoid counting only successful games.

```sh
./start metrics 0xAPPLICATION room-one room-two
```

The report reads game history and checks Ethereum receipts for matching application and InputBox indices. It counts each transaction once per room, including timeout and audit inputs. The verified fraction divides verified outcomes by all supplied registered rooms, including active rooms. Separate intentionally dishonest and timeout scenarios from organic play. Inspect results are provisional until finalized. The report omits rejected transactions, challenges, deposits, withdrawals, off-chain reservations and hosting. Include those separately when assessing costs. For transactions batching unrelated operations the receipt contains total transaction gas. Local test ETH prices do not estimate public costs.

Use the same `VITE_CHAIN_ID`, `VITE_NODE_URL` and `VITE_RPC_URL` as the monitor to report against a deployed network. Public endpoints must use HTTPS. The metrics command needs no signing account. Do not collect chat, passphrases, wallet credentials or private role keys in rehearsal logs.
