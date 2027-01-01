# Moonfall infrastructure handoff

This is a development snapshot. Keep rehearsals on disposable devnet accounts with mock CTSI. Paid release needs independent economic and security review and a multi-device rehearsal.

See [distribution](distribution.md) for GitHub machine releases, Pages and the independent validator command. The source bundle below excludes GitHub workflows.

## Reproduce the snapshot

Run `python3 scripts/handoff.py` to write `.moonfall/moonfall-handoff.zip` and print its SHA-256. Send the expected digest through a trusted channel. The zip includes the files listed in [package-files.txt](../ops/package-files.txt) and internal checksums. Review that list and the files before distributing any new snapshot. Local environment settings, Git history, CI workflows, node data, dependencies and recordings stay outside the bundle.

After checking the archive digest, extract it in a clean directory. Use Linux, Node 24, npm and Python 3.11+. Initial dependency installation requires internet access. Run these commands from the extracted directory.

```sh
sha256sum -c SHA256SUMS
./start test
./start playground dishonest
./start soak --seconds 5 --rooms 24
./start storage-test
python3 -m tests.backend.test_incentives
```

### Walkthrough

Run `./start record` to generate `.moonfall/moonfall-replay.webm`. The silent, captioned recording uses a signed local Classic fixture and the spectator interface. It shows the wrong victim report, evidence, replay and payouts. It does not exercise live custody or a validator tournament.

## Payout comparison

The report computes the largest change in total credited returns for each group size including the moderator. It compares completing a verified game with the moderator alone forfeiting for withholding the audit. Both outcomes use the game's payout function, equal 2,500 CTSI stakes and a 4% host fee. Numbers exclude gas.

| Group when the village wins | Completed audit | Withheld audit | Difference |
| --- | ---: | ---: | ---: |
| Classic moderator and losing wolf | 3,200 | 2,880 | −320 |
| Pack moderator and both losing wolves | 5,700 | 5,400 | −300 |
| Pack moderator alone | 2,650 | 0 | −2,650 |

**Why this works.** The host fee stays fixed. With a single forfeiture the net pool is divided among five Classic or eight Pack seats. Every recipient gets more than the highest verified return (115.2% versus 112% in Classic and 108% versus 106% in Pack, before whole-credit rounding). The guest checks the rounded minimum. Every seat outside a group that includes the moderator therefore gains when the audit is withheld. Conservation means the group must lose the same total. If every seat cooperates, the combined change is zero.

Run `python3 -m unittest tests.backend.test_incentives` to enumerate both winning sides, both table sizes, every group containing the moderator and every stake from 2,500 to 20,000 in 100 CTSI steps. Use `python3 -m tests.backend.test_incentives --stake 5000` to inspect a particular table.

This comparison covers a verified finish versus the moderator alone withholding evidence. It excludes gas, external payments, simultaneous violations and attempts to manipulate the winner. It cannot recover hidden evidence or prove collusion. Require independent review before paid release. Deploy the updated guest, relay and UI together. Existing deployments retain their previous terms. The local Python practice server recalculates unsettled games with the current rewards on restart and caps old simulated Pack gas allowances at the new limit. It preserves the original journal and settled balances.

## Capacity

On the development host, 200,000 synthetic unchallenged receipts retained 52,894,112 traced Python bytes after compaction, down from 97,692,912. The benchmark uses the registry cleanup path. Receipts still grow with settled rooms. Measure the Cartesi guest separately with challenged rooms, concurrent matches and retained output history. Record guest memory, cycle cost, input lag, restart time and disk growth before setting operators' capacity limits.

## Release rehearsal

1. **Infrastructure owner** runs `./start devnet --test`, then the Pack, Portal, wallet, lifecycle and dispute suites described in the [manual](manual.md#headless-tests). Install Docker, Compose, Buildx and riscv64 emulation first. Keep the machine hash, app address and logs with the tested source digest.
2. **Service owner** follows [operations](operations.md) for separate node, validator, keeper, monitor and relay processes. Review the example [Caddyfile](../ops/Caddyfile) and [relay unit](../ops/moonfall-relay.service) before installation. Set `MOONFALL_HOST` to the game hostname. Serve only generated site files at `/srv/moonfall/site`. Install matching sources and dependencies under `/srv/moonfall/current`. Ensure `/usr/bin/node` is Node 24. Create the unprivileged `moonfall` account and a writable persistent `.moonfall` directory under the release root. Populate `/etc/moonfall/relay.env` with only `CHAT_ORIGIN`, `VITE_NODE_URL` and `VITE_APP` from operations. Test WSS, origins and proxy limits.
3. **Players** use six independent devices for Classic and nine for Pack. Reserve and leave without paying. Deposit via Portal, check L2 balances, register and deliberately let one incomplete roster expire. Confirm full stake refunds and zero host fee. Start a filled room, split manual and automatic signing, back up the moderator seat, restore on another device, then reconnect during night. Never share the backup or passphrase. Confirm private wolf delivery, public voting, replay and post-game chat expiry. Check a payout, withdrawal and host-only fee claim against ledger changes.
4. **Operations owner** checks `./start monitor APP --once` and `./start keeper APP --once` with the intended read settings. Rehearse stale RPC, relay restart, alert delivery, late inputs and journal recovery. Require a matching replay after recovery. Record incidents and remediation without credentials or private orders.
5. **Release owner** retains the last working site, relay configuration and deployment manifest. If checks fail, stop admitting new rooms, keep existing users' recovery and withdrawal access available and restore a compatible site and relay together. A frontend rollback cannot change an on-chain guest. Follow the [operations release gates](operations.md) before signing any deployment.
