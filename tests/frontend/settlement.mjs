// Verify the actual settlement notice from the disputed game epoch.
import assert from "node:assert/strict";
import {
  createPublicClient,
  http,
  parseAbi,
  decodeFunctionData,
  hexToString,
  toHex,
  sha256,
  stringToHex,
  isAddress,
} from "viem";
import { setTimeout as sleep } from "node:timers/promises";
const [, , app, room] = process.argv;
assert.ok(isAddress(app) && /^dusk-\d+$/.test(room));
const base = "http://127.0.0.1:6751";
const client = createPublicClient({ transport: http(base + "/anvil") });
assert.equal(await client.getChainId(), 31337);
assert.match(await client.request({ method: "web3_clientVersion" }), /anvil/i);
const abi = parseAbi([
  "function validateOutput(bytes,(uint64,bytes32[])) view",
  "function getOutputsMerkleRootValidator() view returns(address)",
  "function wasInputFinalized(address,uint256,uint256) view returns(bool)",
  "function Notice(bytes)",
]);
const post = async (path, body, type) => {
  const res = await fetch(base + path, {
    method: "POST",
    body,
    headers: { "Content-Type": type },
    signal: AbortSignal.timeout(8000),
  });
  assert.ok(res.ok);
  return res.json();
};
const view = await post("/inspect/" + app, room, "application/octet-stream");
const receipt = JSON.parse(hexToString(view.reports[0].payload));
assert.equal(receipt.id, room);
assert.ok(receipt.settled);
assert.equal(receipt.challenges.length, 1);
const index = BigInt(receipt.output);
const consensus = await client.readContract({
  address: app,
  abi,
  functionName: "getOutputsMerkleRootValidator",
});
let output;
for (let n = 0; n < 45; n++) {
  const response = await post(
    "/rpc",
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "cartesi_getOutput",
      params: { application: app, output_index: toHex(index) },
    }),
    "application/json",
  );
  output = response.result?.data;
  if (output?.output_hashes_siblings?.length) break;
  await sleep(2000);
}
assert.ok(
  output?.output_hashes_siblings?.length,
  "No settlement proof was produced",
);
assert.equal(BigInt(output.index), index);
assert.equal(
  BigInt(output.epoch_index),
  1n,
  "Expected the game in disputed epoch one",
);
const { functionName, args } = decodeFunctionData({
  abi,
  data: output.raw_data,
});
assert.equal(functionName, "Notice");
const notice = JSON.parse(hexToString(args[0]));
assert.equal(notice.game, room);
assert.equal(notice.action, "audit");
assert.equal(sha256(stringToHex(notice.replay)).slice(2), receipt.digest);
const game = JSON.parse(notice.replay);
assert.equal(game.id, room);
assert.equal(game.phase, "closed");
assert.deepEqual(game.result, notice.result);
assert.equal(game.result.status, "invalid");
assert.equal(game.result.payouts[game.moderator], 0);
assert.equal(game.result.violations[0].reason, "Wrong victim");
assert.equal(BigInt(output.input_index), BigInt(game.result.index));
assert.ok(
  await client.readContract({
    address: consensus,
    abi,
    functionName: "wasInputFinalized",
    args: [app, BigInt(game.result.index), BigInt(game.result.block)],
  }),
);
const validate = (data) =>
  client.readContract({
    address: app,
    abi,
    functionName: "validateOutput",
    args: [data, [index, output.output_hashes_siblings]],
  });
await validate(output.raw_data);
await assert.rejects(validate(output.raw_data + "00"), /revert/i);
console.log(
  "Dave finalized the disputed audit. The application accepted its proof and rejected altered bytes.",
  room,
);
