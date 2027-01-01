# Release a machine and publish Moonfall

Moonfall distributes a network-specific Cartesi Machine on GitHub Releases. The website follows in a separate Pages deployment once the application exists and its node is reachable. Operators run their own validators. Start on a disposable devnet. Sepolia is the first public rehearsal target.

## Prepare the host

Use Linux, Node.js 24, npm, Python 3.11+, curl, tar, flock and Docker with Compose, Buildx and riscv64 emulation. Run these before loading validator credentials.

```sh
./start doctor
./start env
```

The launcher installs locked npm dependencies when needed. The doctor checks local tools and exits nonzero when a prerequisite is missing. If Docker fails, check the daemon and your Docker context. On WSL2, start Docker Desktop on Windows and [enable integration for the Linux distribution](https://docs.docker.com/desktop/features/wsl/) under **Settings → Resources → WSL Integration**. Check that `docker info` shows a server. For emulation, confirm an enabled `riscv64` or `qemu-riscv64` binfmt handler on the Docker host. A remote Docker daemon may have a different setup than the local kernel.

## Release a machine

1. Set up a protected GitHub environment named `testnet` with a public `TESTNET_OPERATOR` variable. This address is baked into the machine as the sole host fee recipient. Use a separate `mainnet` environment and `MAINNET_OPERATOR` for a reviewed Ethereum deployment. Restrict tag creation and require approval for production.
2. After review, a maintainer publishes a new tag matching `vMAJOR.MINOR.PATCH-testnet` or `vMAJOR.MINOR.PATCH-mainnet`. The release workflow runs Moonfall checks at that commit, builds the guest, extracts the archive in a fresh directory and recomputes its machine hash. Only the final GitHub release job gets repository write permission.
3. Review the run summary, commit, operator, chain, CTSI, Portal, InputBox, Dave factory and staging period. GitHub publishes `manifest.json`, `snapshot.tar.gz` and `SHA256SUMS`. No wallet is involved in publishing. Keep a separate trusted copy of the hash and checksums. The snapshot checksum verifies bytes. The machine hash identifies the initial state.

Use the same source revision for the first deployment and validator installation. In the ignored root `.env`, set the public fields below. Replace the examples with the reviewed values. The downloader expects a public GitHub repository.

```dotenv
TESTNET_REPOSITORY=stephenctw/moonfall
TESTNET_RELEASE=v1.0.0-testnet
TESTNET_OPERATOR=0xPUBLIC_FEE_ADDRESS
TESTNET_MACHINE_HASH=0xREVIEWED_64_HEX_DIGITS
```

```sh
./start fetch testnet
./start deploy testnet --resume
```

Fetch stages files under `.moonfall/testnet/`, checks the manifest against local settings, verifies the archive and hashes the extracted machine with the pinned runtime. A verified cached image with the same hash can be reused offline if the runtime is installed. Fetch selects that snapshot for `--resume` and `site`. Older builds stay on disk. A mismatch stops installation. Preserve any live validator directory while investigating.

Prepare validator hosts and funded signers **before** signing. Open the local deployment page, review network and predicted addresses in MetaMask and follow the [deployment checklist](manual.md#deploy-to-devnet-testnet-or-mainnet). Keep the deployment block and transaction receipt. Add the verified application address to `TESTNET_APP`.

## Run an independent PRT validator

Install the [Rollups Node 2.0.0-beta.1 binaries](https://github.com/cartesi/rollups-node/tree/v2.0.0-beta.1) and matching machine runtime. Provision a dedicated PostgreSQL database and historical Ethereum RPC. Keep the validator working directory persistent. Each validator needs its own database and two distinct funded signing accounts for the claimer and PRT service. Keep both separate from the operator and keeper.

Set these in the service manager on the validator host. Only the file paths go in the service environment. Use owner-readable files outside the repository for the keys. Keep credentials out of GitHub, the website and the deployment .env.

```sh
export CARTESI_DATABASE_CONNECTION='postgres://localhost/moonfall'
export CARTESI_BLOCKCHAIN_HTTP_ENDPOINT='https://YOUR_PRIVATE_SEPOLIA_RPC'
export CARTESI_AUTH_PRIVATE_KEY_FILE='/run/secrets/moonfall-claimer'
export CARTESI_PRT_AUTH_PRIVATE_KEY_FILE='/run/secrets/moonfall-prt'
./start doctor testnet
./start validator testnet
```

The network doctor checks public pins, local CLI availability and signer file access. It does not submit transactions or check balances. The validator command checks the deployed contracts against the configured application, fetches or verifies the machine, initializes and checks the schema without upgrading it, then registers the app with `--prt`. On restart it checks the existing registration. A conflicting database stops startup. The node runs in the foreground **with claim submission enabled and can spend gas**. Supervise the process, check synchronization, funding and epoch progress. Never run simultaneous instances using the same signer.

The launcher defaults HTTP services to loopback. Configure exact player origins in `CARTESI_JSONRPC_CORS_ALLOWED_ORIGINS` and `CARTESI_INSPECT_CORS_ALLOWED_ORIGINS` on the player-facing node. Proxy read-only RPC and inspect over HTTPS. Follow [operations](operations.md) for relay, keeper, monitoring and recovery. Independent validators need no public web endpoint.

## Publish the website

Enable GitHub Pages with GitHub Actions as the source. Use the selected network environment for these **public** variables.

| Variable | Value |
| --- | --- |
| `PAGES_RELEASE` and `PAGES_MACHINE_HASH` | Reviewed tag and machine hash |
| `PAGES_OPERATOR` and `PAGES_APP` | Operator and verified application addresses |
| `PAGES_NODE_URL` | Public HTTPS Rollups Node base URL |
| `PAGES_RPC_URL` | Public browser-safe Ethereum RPC, optional |
| `PAGES_CHAT_URL` | Required WSS relay base including the proxy path |

Set `CHAT_ORIGIN` on the external relay to the exact site origin without the project path. Pages hosts only static files. Confirm the relay, keeper, monitor and node are running. Set the **repository** variable `PAGES_NETWORK` to `testnet` or `mainnet` to opt in. Leave it unset to skip publication. One Pages site serves one network.

A successful **Moonfall checks** run for the current main commit triggers publication. A maintainer can also dispatch those checks on main after changing settings. The site workflow verifies the pinned release, on-chain application and inspected guest settings before building. It publishes only the generated site, including public deployment metadata. The separate `moonfall-frontend` Actions artifact contains the site archive. Keep a copy before it expires. Site assets work under a repository subpath or custom domain.

## Rehearse before accepting stakes

Check the [release gates](handoff.md#release-rehearsal) on the actual host. Rehearse a Portal deposit, a complete match, timeout and disputed settlement, both player and operator withdrawals, and custody reconciliation. Restore the node from the archived snapshot on a separate host without running a second signer process. If checks fail, stop new admissions and retain recovery and withdrawals for existing players.

For Ethereum replace the network and variable prefix with `mainnet` and `MAINNET_`. Starting a mainnet validator additionally requires `MOONFALL_VALIDATE_MAINNET=yes`. Mainnet remains experimental pending independent review. Publishing a different guest creates a different application identity. Keep the old deployment available for prior balances and disputes.
