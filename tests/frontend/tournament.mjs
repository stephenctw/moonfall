// Accelerate only the deliberately idle vandal's clock on our local devnet.
import {
  createPublicClient,
  http,
  parseAbi,
  parseAbiItem,
  isAddress,
} from "viem";
import assert from "node:assert/strict";
const app = process.argv[2];
assert(isAddress(app), "Pass the local application address");
const rpc = createPublicClient({
  transport: http("http://127.0.0.1:6751/anvil"),
});
assert.equal(await rpc.getChainId(), 31337);
assert.match(await rpc.request({ method: "web3_clientVersion" }), /anvil/i);
const abi = parseAbi([
  "function getOutputsMerkleRootValidator() view returns(address)",
  "function getCurrentSealedEpoch() view returns(uint256,uint256,uint256,address,bool,uint256,bytes32,bytes32)",
  "function commitmentStanding(bytes32) view returns((bool,bytes32,address,bool,uint64,uint64))",
  "function tournamentStanding() view returns((uint8,bool,bool,bytes32,bytes32,bytes32,uint64,uint64))",
  "function getMatchCreatedCount() view returns(uint256)",
]);
const read = (address, functionName, ...args) =>
  rpc.readContract({ address, abi, functionName, args });
const consensus = await read(app, "getOutputsMerkleRootValidator");
const current = () => read(consensus, "getCurrentSealedEpoch");
const [epoch, lower, upper, tournament] = await current();
console.log({ epoch, lower, upper, tournament });
if (process.argv[3] !== undefined)
  assert.equal(
    epoch,
    BigInt(process.argv[3]),
    "Expected a fresh dispute devnet",
  );
const pause = () => new Promise((resolve) => setTimeout(resolve, 3000));
const event = parseAbiItem(
  "event CommitmentJoined(bytes32 indexed commitment, bytes32 finalStateHash,address indexed submitter)",
);
const vandal = "0x02484cb50aac86eae85610d6f4bf026f30f6627d"; // CLI devnet account 21
for (let n = 0; n < 300; n++) {
  const logs = await rpc.getLogs({ address: tournament, fromBlock: 0n, event });
  const bad = logs.find((l) => l.args.submitter.toLowerCase() === vandal);
  const honest = logs.find((l) => l.args.submitter.toLowerCase() !== vandal);
  if (bad && honest) {
    assert.notEqual(bad.args.commitment, honest.args.commitment);
    const [, , , running, deadline] = await read(
      tournament,
      "commitmentStanding",
      bad.args.commitment,
    );
    const block = await rpc.getBlockNumber({ cacheTime: 0 });
    if (
      running &&
      deadline > block &&
      (await read(tournament, "getMatchCreatedCount")) > 0n
    ) {
      const count = deadline - block + 1n;
      assert(count <= 1000n);
      console.log("Advancing local vandal timeout by", count, "blocks");
      await rpc.request({
        method: "anvil_mine",
        params: ["0x" + count.toString(16)],
      });
    }
    if ((await current())[0] > epoch) {
      assert.ok(
        (await read(tournament, "getMatchCreatedCount")) > 0n,
        "Missing conflicting validator match",
      );
      const result = await read(tournament, "tournamentStanding");
      assert.equal(result[3], honest.args.commitment);
      console.log("Dave accepted the honest commitment", result[3]);
      process.exit(0);
    }
  }
  await pause();
}
throw Error("No completed dispute. Check that ./start dispute is running.");
