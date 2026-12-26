import { test } from "node:test";
import assert from "node:assert/strict";
import { toFunctionSelector, zeroAddress, zeroHash } from "viem";
import {
  planFor,
  checkChain,
  deployment,
  chainFor,
  abi,
} from "../../infrastructure/deployment/protocol.mjs";

const address = (digit) => "0x" + digit.repeat(40);
const operator = address("a"),
  app = address("b"),
  consensus = address("c");
const hash = "0x" + "ab".repeat(32);
const testnet = planFor("testnet", operator, hash);
const mainnet = planFor("mainnet", operator, hash);
function mock(plan, change = {}) {
  const values = {
    decimals: 18,
    symbol: "CTSI",
    calculateDaveAppAddress: [app, consensus],
    isForeclosed: false,
    getTemplateHash: hash,
    getInputBox: plan.inputBox,
    getOutputsMerkleRootValidator: consensus,
    getApplicationContract: app,
    getClaimStagingPeriod: BigInt(plan.stagingBlocks),
    ...change,
  };
  return {
    getChainId: async () => plan.assets.chain,
    getCode: async () => "0x12",
    readContract: async ({ functionName }) => values[functionName],
  };
}
test("Dave v3.0.0-beta.1 release selectors and deployment settings", () => {
  const selectors = {
    calculateDaveAppAddress: "5592ff8a",
    newDaveApp: "7ea1763b",
    getTemplateHash: "61b12c66",
    getInputBox: "00aace9a",
    getOutputsMerkleRootValidator: "a94dfc5a",
    getApplicationContract: "c050be00",
    getClaimStagingPeriod: "a04c6564",
    isForeclosed: "83e4fbcd",
  };
  for (const [name, selector] of Object.entries(selectors))
    assert.equal(
      toFunctionSelector(abi.find((f) => f.name === name)),
      "0x" + selector,
    );
  assert.deepEqual(deployment(testnet).args, [
    hash,
    30n,
    zeroAddress,
    [],
    [zeroAddress, 0, 0, 0n, zeroAddress],
    zeroHash,
  ]);
  assert.equal(deployment(mainnet).args[1], 7200n);
});
test("public profiles reject ambiguous operators and cross-network reuse", async () => {
  for (const value of [
    zeroAddress,
    "oops",
    testnet.assets.token,
    testnet.factory,
  ])
    assert.throws(() => planFor("testnet", value, hash));
  assert.throws(() => planFor("devnet", operator, hash));
  assert.throws(() => planFor("mainnet", operator, "0xab"));
  assert.equal(chainFor(testnet).id, 11155111);
  assert.equal(chainFor(mainnet).id, 1);
  assert.notEqual(testnet.factory, mainnet.factory);
  assert.notEqual(testnet.assets.token, mainnet.assets.token);
  await assert.rejects(checkChain(mock(testnet), mainnet), /Wrong Ethereum/);
});
for (const p of [testnet, mainnet]) {
  test(
    p.name + " distinguishes an empty address from a verified deployment",
    async () => {
      const rpc = mock(p);
      assert.deepEqual(await checkChain(rpc, p), {
        app,
        consensus,
        exists: true,
      });
      rpc.getCode = async ({ address }) => (address === app ? "0x" : "0x12");
      assert.deepEqual(await checkChain(rpc, p), {
        app,
        consensus,
        exists: false,
      });
      rpc.getCode = async () => undefined;
      await assert.rejects(checkChain(rpc, p), /Missing contract/);
    },
  );
  test(
    p.name + " rejects wrong token, guest or consensus and foreclosed apps",
    async () => {
      for (const change of [
        { symbol: "OTHER" },
        { decimals: 6 },
        { getTemplateHash: zeroHash },
        { getInputBox: zeroAddress },
        { getApplicationContract: operator },
        { getOutputsMerkleRootValidator: app },
        { getClaimStagingPeriod: 0n },
        { isForeclosed: true },
      ])
        await assert.rejects(
          checkChain(mock(p, change), p),
          /Unexpected CTSI|mismatch/,
        );
    },
  );
}
