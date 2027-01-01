# Moonfall

**Moonfall is a multiplayer Werewolf game built with Python, React and Cartesi Rollups.** Classic seats one wolf, four villagers and a moderator. Pack has nine seats with optional stakes in human rooms. Devnet, Sepolia and Ethereum mainnet send moves through Cartesi’s InputBox to the Python game in the Cartesi Machine.

[Developer quickstart](docs/customizing.md) · [Interactive rules](docs/game-flow.html) · [Printable guide](docs/game-flow.pdf) · [Game map](docs/game-map.png) · [Operations and recovery](docs/operations.md)

[Infrastructure handoff and release gates](docs/handoff.md) · [Local walkthrough recording](docs/handoff.md#walkthrough)

**Paid rooms remain experimental.** The [payout comparison](docs/handoff.md#payout-comparison) checks whether a moderator and other seats can increase their total returns by withholding the audit. Independent review is still needed before paid launch.

## Repository map

| Directory | What lives here |
| --- | --- |
| [application/backend](application/backend/) | Python game rules, replay and payouts |
| [application/frontend](application/frontend/) | React lobby, game table and wallet |
| [infrastructure](infrastructure/) | Cartesi, token transfers, networking and deployment |
| [tests](tests/) | Guest, browser and devnet scenarios |
| [ops](ops/) and [.github/workflows](.github/workflows/) | Service templates, checks, releases and Pages |

Run `./start doctor` to check local prerequisites. See [machine releases, validator setup and GitHub Pages](docs/distribution.md) for public hosting.

## Play Devnet

Use Linux or WSL with Node.js 24, npm, Python 3.11+, flock and Docker with Compose, Buildx and riscv64 emulation. Start Docker, then run

```sh
git clone https://github.com/stephenctw/moonfall.git
cd moonfall
./start devnet
```

Open [Moonfall](http://127.0.0.1:5174/) when Vite is ready. `./start` is equivalent. The old `local` and `demo` commands now start the same stack. The first run downloads dependencies and builds the machine. The Docker Compose project is `moonfall`. The launcher starts Anvil, Rollups contracts, a Dave validator, an ERC-20 mock, the timeout keeper, chat and the UI. It gives the first nine Anvil wallets mock tokens on L1. Their game balances start at zero. No wallet setup is needed for bots. **Use a trusted machine and network.** Docker publishes port 6751 with unlocked development accounts. Keep it firewalled. Never send real assets to development addresses.

[Fund a local table](docs/manual.md#fund-a-local-table) · [Connect MetaMask](docs/manual.md#local-cartesi-and-metamask) · [How to play Pack](docs/pack.md)

Use the local ERC-20 Portal to move mock CTSI into the game. Choose solo, pass and play, watch a match or reserve a table with friends. Human reservations are free. Registration locks a stake only after the table fills. You can opt in to automatic signing for one game.

## Try the game logic without Docker

From the project directory, run these commands with Node.js 24, npm and Python 3.11+.

```sh
./start playground dishonest
./start test
```

The playground runs an encrypted match where the moderator reports the wrong victim. The Python verifier opens the final evidence and checks who should lose their stake. The test suite exercises the guest, relay and browser locally. Run `./start record` to capture the replay walkthrough.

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

[Infrastructure](infrastructure/) handles the Cartesi input loop, wallets, session keys, token transfers, networking and deployment. Keep the same command and state formats to reuse those pieces. The [test suite](docs/manual.md#headless-tests) exercises both layers.

## How it fits together

React sends signed game actions through InputBox. The Cartesi Machine executes the Python state machine. The final audit checks encrypted night actions against the public record, then credits the result. A player can challenge a replay and join another game. Dave validators separately check the execution of the rollup. Chat and reservations stay off-chain.

- [Player and operator manual](docs/manual.md)
- [Fees and payouts](docs/manual.md#fees-and-incentives)
- [Verify a replay](docs/manual.md#reproduce-a-result-without-a-wallet)
- [Rehearse a validator dispute](docs/manual.md#reproduce-a-dispute)
- [Deploy a network](docs/manual.md#deploy-to-devnet-testnet-or-mainnet)
- [Tests and recovery](docs/manual.md#headless-tests)
