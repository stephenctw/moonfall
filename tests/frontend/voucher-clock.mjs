// Run only after the isolated lifecycle scenario has closed every game.
// Advance empty Anvil blocks. Dave still has to seal, validate and finalize.
import {
  createPublicClient,
  http,
  parseAbi,
  isAddress,
  hexToString,
  toHex,
} from "viem";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const base = "http://127.0.0.1:6751",
  app = process.argv[2];
assert.ok(isAddress(app));
const rpc = createPublicClient({ transport: http(base + "/anvil") });
assert.equal(await rpc.getChainId(), 31337);
assert.match(await rpc.request({ method: "web3_clientVersion" }), /anvil/i);
const abi = parseAbi([
  "function getOutputsMerkleRootValidator() view returns(address)",
  "function getCurrentSealedEpoch() view returns(uint256,uint256,uint256,address,bool,uint256,bytes32,bytes32)",
  "function tournamentStanding() view returns((uint8,bool,bool,bytes32,bytes32,bytes32,uint64,uint64))",
]);
const read = (address, functionName) =>
  rpc.readContract({ address, abi, functionName });
const validator = await read(app, "getOutputsMerkleRootValidator");
const advanced = new Set();
async function inspect(query) {
  const r = await fetch(base + "/inspect/" + app, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: query,
    signal: AbortSignal.timeout(15000),
  });
  return JSON.parse(hexToString((await r.json()).reports[0].payload));
}
const vouchers = await inspect("@outputs/0");
assert.equal(vouchers.length, 3);
const output = await fetch(base + "/rpc", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "cartesi_getOutput",
    params: {
      application: app,
      output_index: toHex(BigInt(vouchers.at(-1).output)),
    },
  }),
});
const last = BigInt((await output.json()).result.data.input_index);
for (let i = 0; i < 160; i++) {
  const [epoch, lower, , tournament] = await read(
    validator,
    "getCurrentSealedEpoch",
  );
  if (lower > last) {
    console.log("All three voucher inputs passed Dave finality");
    process.exit(0);
  }
  const standing = await read(tournament, "tournamentStanding");
  if (
    !advanced.has(epoch) &&
    standing[0] === 1 &&
    standing[1] &&
    !/^0x0+$/.test(standing[3]) &&
    advanced.size < 12
  ) {
    assert.equal(
      (await inspect("?{}")).total,
      0,
      "Cannot advance time during a live game",
    );
    advanced.add(epoch);
    console.log("Mining empty local blocks for epoch", epoch);
    for (let chunk = 0; chunk < 8; chunk++) {
      if ((await read(validator, "getCurrentSealedEpoch"))[0] !== epoch) break;
      assert.equal((await inspect("?{}")).total, 0);
      await rpc.request({ method: "anvil_mine", params: ["0x64"] });
      await wait(1000);
    }
  }
  await wait(5000);
}
throw Error("Timed out waiting for all three voucher inputs to finalize");
