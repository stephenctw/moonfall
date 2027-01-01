import { addInput } from "../cartesi/contracts.ts";
// Fresh disposable Cartesi Anvil only. Account #9's first CREATE is pinned in the guest.
import {
  createWalletClient,
  publicActions,
  http,
  parseAbi,
  stringToHex,
  isAddress,
  hexToString,
  parseEther,
} from "viem";
import { foundry } from "viem/chains";
import solc from "solc";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:6751";
const app = process.argv[2];
const { operator, portal, token, chain } = JSON.parse(
  readFileSync("infrastructure/tokens/assets.json"),
);
const client = createWalletClient({
  chain: foundry,
  transport: http(base + "/anvil"),
}).extend(publicActions);
assert.equal(chain, 31337);
assert.equal(await client.getChainId(), 31337);
assert.match(await client.request({ method: "web3_clientVersion" }), /anvil/i);
assert.ok(await client.getCode({ address: portal }));
const addresses = await client.getAddresses();
assert.equal(addresses[9].toLowerCase(), operator);
const abi = parseAbi([
  "function faucet()",
  "function approve(address,uint256) returns(bool)",
  "function depositErc20Tokens(address,address,uint256,bytes)",
  addInput,
  "function balanceOf(address) view returns(uint256)",
]);
async function mined(hash) {
  const receipt = await client.waitForTransactionReceipt({
    hash: await hash,
    pollingInterval: 250,
  });
  assert.equal(receipt.status, "success");
  return receipt;
}
const result = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources: {
        "MockCTSI.sol": {
          content: readFileSync("scripts/MockCTSI.sol", "utf8"),
        },
      },
      settings: {
        evmVersion: "paris",
        outputSelection: {
          "*": { "*": ["evm.bytecode", "evm.deployedBytecode"] },
        },
      },
    }),
  ),
);
if (!result.contracts) throw Error(JSON.stringify(result.errors));
const code = result.contracts["MockCTSI.sol"].MockCTSI.evm;
const fresh = !(await client.getCode({ address: token }));
if (fresh) {
  assert.equal(await client.getTransactionCount({ address: operator }), 0);
  const receipt = await mined(
    client.deployContract({
      account: operator,
      abi: [],
      bytecode: "0x" + code.bytecode.object,
    }),
  );
  assert.equal(receipt.contractAddress.toLowerCase(), token);
}
assert.equal(
  await client.getCode({ address: token }),
  "0x" + code.deployedBytecode.object,
);
console.log("Mock token ready", token);
if (!app) process.exit();
assert.ok(isAddress(app) && (await client.getCode({ address: app })));
const inspect = async (who) => {
  const res = await fetch(base + "/inspect/" + app, {
    method: "POST",
    body: "?" + JSON.stringify({ who }),
    headers: { "Content-Type": "application/octet-stream" },
  });
  const data = await res.json();
  return JSON.parse(hexToString(data.reports[0].payload));
};
const waitFor = async (who, fn) => {
  for (let i = 0; i < 60; i++) {
    const data = await inspect(who);
    if (fn(data)) return data;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw Error("Rollup did not accept the expected transfer");
};
const inputBox = "0xEbE915623f5887426C23C89fbD1de5c497e0e08E";
const initial = await inspect();
assert.equal(initial.assets.token, token);
assert.equal(initial.assets.portal, portal);
const fixture = ["--fixture", "--withdraw"].includes(process.argv[3]);
for (const account of addresses.slice(0, 9)) {
  const call = (address, functionName, ...args) =>
    mined(client.writeContract({ account, address, functionName, args, abi }));
  const who = account.toLowerCase();
  if (!fixture) {
    // On reattach a zero L1 balance can also mean a full deposit.
    const balance = () =>
      client.readContract({
        address: token,
        abi,
        functionName: "balanceOf",
        args: [account],
      });
    if (!fresh) {
      if ((await balance()) > 0n) continue;
      const minted = await client.getContractEvents({
        address: token,
        abi: parseAbi([
          "event Transfer(address indexed from,address indexed to,uint256 amount)",
        ]),
        eventName: "Transfer",
        fromBlock: 0n,
      });
      if (
        minted.some(
          (e) =>
            e.args.from === "0x0000000000000000000000000000000000000000" &&
            e.args.to?.toLowerCase() === who,
        )
      )
        continue;
    }
    await call(token, "faucet");
    assert.equal(
      await balance(),
      parseEther("100000"),
      "Faucet did not credit " + who,
    );
    console.log("L1 ready", who);
    continue;
  }
  const balance = (await inspect(who)).balances[who] || 0;
  if (balance >= 20000) continue;
  const amount = parseEther("30000");
  if (
    (await client.readContract({
      address: token,
      abi,
      functionName: "balanceOf",
      args: [account],
    })) < amount
  )
    await call(token, "faucet");
  await call(token, "approve", portal, amount);
  await call(portal, "depositErc20Tokens", token, app, amount, "0x");
  console.log("Deposited", who);
}
if (!fixture) {
  console.log(
    "L1 wallets ready. Approve and deposit through the Portal in Moonfall.",
  );
  process.exit();
}
for (const p of addresses.slice(0, 9)) {
  const who = p.toLowerCase();
  await waitFor(who, (data) => data.balances[who] >= 20000);
}
console.log("Deposits credited");
if (process.argv[3] === "--withdraw") {
  const account = addresses[0].toLowerCase();
  const nonce = (await inspect(account)).nonce;
  await mined(
    client.writeContract({
      account,
      address: inputBox,
      abi,
      functionName: "addInput",
      args: [
        app,
        stringToHex(
          JSON.stringify({
            version: 1,
            action: "withdraw",
            nonce,
            amount: String(parseEther("42")),
          }),
        ),
      ],
    }),
  );
  const state = await waitFor(
    account,
    (data) => data.withdrawals[account]?.[0]?.nonce === nonce,
  );
  console.log("Voucher", state.withdrawals[account][0]);
}
