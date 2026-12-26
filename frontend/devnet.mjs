import { readArchive } from "./src/archive.ts";
// Run against the local CLI devnet only. Use Anvil's unlocked test accounts.
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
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
const accounts = (await wallet.getAddresses())
  .slice(0, 6)
  .map((a) => a.toLowerCase());
const room = "dusk-" + Date.now();
const honest = process.argv[3] === "--honest";
const commands = JSON.parse(
  execFileSync(
    "python3",
    [
      "-m",
      "backend.tests.transcript",
      room,
      ...accounts,
      ...(honest ? ["--honest"] : []),
    ],
    { encoding: "utf8" },
  ),
);
const timeout = process.argv[3] === "--timeout";
const evidence = commands.find(([, c]) => c.action === "audit")[1].value;
if (timeout) {
  assert.match(await rpc.request({ method: "web3_clientVersion" }), /anvil/i);
  // Stop before the fifth night move. Attempt that move again after expiry.
  commands.splice(
    commands.findIndex(
      ([actor, c]) => actor === accounts[5] && c.action === "move",
    ) + 1,
  );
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
  if (timeout && command.action === "move" && account === accounts[5]) {
    await rpc.waitForTransactionReceipt({ hash: hashes.at(-1) });
    const head = await rpc.getBlock({ blockTag: "latest" });
    await rpc.request({
      method: "evm_setNextBlockTimestamp",
      params: [Number(head.timestamp) + 151],
    });
    await rpc.request({ method: "evm_mine", params: [] });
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
await Promise.all(
  hashes.map((hash) => rpc.waitForTransactionReceipt({ hash })),
);
console.log(room, hashes.length, "inputs mined");
for (let i = 0; i < 100; i++) {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  const game = await archive();
  if (!game) continue;
  if (game.challenges?.length) {
    if (honest) {
      assert.equal(game.result.status, "verified");
      assert.equal(game.result.payouts[accounts[2]], 2900);
      assert.equal(game.result.payouts.deployer, 600);
      console.log(
        "Verified player winnings and hosting fee",
        game.result.index,
      );
      process.exit(0);
    }
    if (timeout) {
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
