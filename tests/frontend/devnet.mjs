import { readArchive } from "../../infrastructure/cartesi/archive.ts";
// Run against the local CLI devnet only. Use Anvil's unlocked test accounts.
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  parseEventLogs,
  toHex,
  stringToHex,
  hexToString,
  isAddress,
} from "viem";
import { foundry } from "viem/chains";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const address = process.argv[2];
assert(isAddress(address), "Pass the application address");
const url = "http://127.0.0.1:6751";
const options = { chain: foundry, transport: http(url + "/anvil") };
const rpc = createPublicClient(options);
const wallet = createWalletClient(options);
assert.equal(await rpc.getChainId(), 31337);
assert.match(await rpc.request({ method: "web3_clientVersion" }), /anvil/i);
assert.ok(await rpc.getCode({ address }));
assert.ok(
  [
    undefined,
    "--honest",
    "--wolf-win",
    "--timeout",
    "--withheld",
    "--pack",
  ].includes(process.argv[3]),
  "Unknown scenario",
);
const pack = process.argv[3] === "--pack";
const accounts = (await wallet.getAddresses())
  .slice(0, pack ? 9 : 6)
  .map((a) => a.toLowerCase());
const room = process.env.MOONFALL_TEST_ROOM || "dusk-" + Date.now();
const wolfWin = process.argv[3] === "--wolf-win";
const honest = process.argv[3] === "--honest" || wolfWin;
const withheld = process.argv[3] === "--withheld";
const commands = JSON.parse(
  execFileSync(
    "python3",
    [
      "-m",
      "tests.backend.transcript",
      room,
      ...accounts,
      ...(wolfWin ? ["--wolf-win"] : honest || withheld ? ["--honest"] : []),
    ],
    { encoding: "utf8" },
  ),
);
const timeout = process.argv[3] === "--timeout";
const evidence = commands.find(([, c]) => c.action === "audit")[1].value;
if (timeout) {
  // Stop before the fifth night move. Attempt that move again after expiry.
  commands.splice(
    commands.findIndex(
      ([actor, c]) => actor === accounts[5] && c.action === "move",
    ) + 1,
  );
}
if (withheld) {
  const audit = commands.findIndex(([, cmd]) => cmd.action === "audit");
  const turn = commands[audit][1].turn;
  commands[audit] = [
    accounts[1],
    { version: 1, game: room, turn, action: "timeout" },
  ];
}
async function archive() {
  const response = await fetch(url + "/inspect/" + address, {
    method: "POST",
    body: room,
    headers: { "Content-Type": "application/octet-stream" },
  });
  const { reports } = await response.json();
  if (!reports?.length) return;
  const data = JSON.parse(hexToString(reports[0].payload));
  if (data.settled) {
    try {
      return await readArchive(url, address, data);
    } catch (e) {
      if (e.message !== "Waiting for the settlement notice") throw e;
    }
  }
}
const hashes = [];
for (const [account, command] of commands) {
  const lateMove =
    timeout && command.action === "move" && account === accounts[5];
  if (lateMove || (withheld && command.action === "timeout")) {
    await rpc.waitForTransactionReceipt({ hash: hashes.at(-1) });
    const head = await rpc.getBlock({ blockTag: "latest" });
    await rpc.request({
      method: "evm_setNextBlockTimestamp",
      params: [Number(head.timestamp) + (withheld ? 331 : 151)],
    });
    await rpc.request({ method: "evm_mine", params: [] });
  }
  if (lateMove) {
    commands.push(
      [
        accounts[1],
        { version: 1, game: room, turn: command.turn, action: "timeout" },
      ],
      [
        accounts[0],
        {
          version: 1,
          game: room,
          turn: command.turn + 1,
          action: "audit",
          value: evidence,
        },
      ],
      [
        accounts[5],
        { version: 1, game: room, turn: command.turn + 2, action: "challenge" },
      ],
    );
  }
  if (command.action === "challenge") {
    for (let i = 0; i < 100; i++) {
      const game = await archive();
      if (game) {
        command.replay = game.replay;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    assert.ok(command.replay, "Missing settlement notice");
  }
  hashes.push(
    await wallet.writeContract({
      account,
      address: "0xEbE915623f5887426C23C89fbD1de5c497e0e08E",
      abi: parseAbi(["function addInput(address,bytes) returns(bytes32)"]),
      functionName: "addInput",
      args: [address, stringToHex(JSON.stringify(command))],
    }),
  );
}
const receipts = await Promise.all(
  hashes.map((hash) => rpc.waitForTransactionReceipt({ hash })),
);
for (const receipt of receipts) assert.equal(receipt.status, "success");
console.log(room, hashes.length, "inputs mined");
for (let i = 0; i < 100; i++) {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  const game = await archive();
  if (!game) continue;
  if (game.challenges?.length) {
    assert.equal(game.challenges.length, 1);
    assert.equal(game.challenges[0], commands.at(-1)[0]);
    assert.equal(
      Object.values(game.result.payouts).reduce((a, b) => a + b, 0),
      pack ? 22500 : 15000,
    );
    if (pack) {
      assert.equal(game.result.status, "verified");
      assert.equal(game.result.winner, "wolf");
      assert.equal(game.result.payouts.deployer, 900);
      assert.equal(game.result.payouts[game.moderator], 2650);
      for (const [player, role] of Object.entries(game.result.roles))
        assert.equal(game.result.payouts[player], role === "W" ? 2650 : 2275);
      console.log(
        "Paid Pack · nine deposits, three casualties, replay challenge and payouts passed",
      );
      process.exit(0);
    }
    if (withheld) {
      assert.equal(game.result.missing, "audit");
      assert.equal(game.result.status, "incomplete");
      assert.deepEqual(game.result.penalties, { [accounts[0]]: 2500 });
      assert.equal(game.result.payouts[accounts[0]], 0);
      assert.equal(game.result.payouts.deployer, 600);
      for (const p of accounts.slice(1))
        assert.equal(game.result.payouts[p], 2880);
      assert.ok(!game.result.evidence);
      console.log(
        "Withheld audit, full moderator penalty, five equal returns and timeout challenge passed",
      );
      process.exit(0);
    }
    if (honest) {
      assert.equal(game.result.status, "verified");
      assert.equal(game.result.winner, wolfWin ? "wolf" : "village");
      assert.equal(game.result.payouts[accounts[2]], wolfWin ? 2200 : 2800);
      assert.equal(game.result.payouts.deployer, 600);
      console.log(
        "Verified player winnings and hosting fee",
        game.result.index,
      );
      process.exit(0);
    }
    if (timeout) {
      // Ethereum mined the late move. The Cartesi guest must reject that same input.
      const receipt =
        receipts[
          commands.findIndex(
            ([actor, cmd]) => actor === accounts[5] && cmd.action === "move",
          )
        ];
      const [event] = parseEventLogs({
        abi: parseAbi([
          "event InputAdded(address indexed appContract,uint256 indexed index,bytes input)",
        ]),
        logs: receipt.logs,
      });
      assert.equal(event.args.appContract.toLowerCase(), address.toLowerCase());
      const response = await fetch(url + "/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          method: "cartesi_getInput",
          params: {
            application: address,
            input_index: toHex(event.args.index),
          },
        }),
      });
      const input = (await response.json()).result.data;
      assert.equal(
        input.transaction_hash.toLowerCase(),
        receipt.transactionHash.toLowerCase(),
      );
      assert.equal(input.status, "REJECTED");
      assert.deepEqual(game.result.penalties, { [accounts[5]]: 2500 });
      assert.equal(game.result.payouts[accounts[5]], 0);
      assert.equal(game.result.missing, "night");
      assert.equal(game.history.filter((e) => e.action === "move").length, 4);
      console.log(
        "Late action rejected, only the missing seat penalized, replay confirmed",
      );
      process.exit(0);
    }
    assert.equal(game.result.status, "invalid");
    assert.equal(game.result.payouts[accounts[0]], 0);
    console.log(
      "Moderator slashed and replay challenged",
      game.result.index,
      game.result.violations,
    );
    process.exit(0);
  }
}
throw Error("No challenged result received");
