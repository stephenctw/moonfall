// Read-only by default. An explicit --submit authorizes timeout inputs only.
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  hexToString,
  stringToHex,
  isAddress,
} from "viem";
import networks from "../backend/networks.json" with { type: "json" };
import { foundry, sepolia, mainnet } from "viem/chains";
import { setTimeout as pause } from "node:timers/promises";
const app = process.argv[2];
if (!isAddress(app)) throw Error("Pass an application address");
const chain = [foundry, sepolia, mainnet].find(
  (c) => c.id === Number(process.env.VITE_CHAIN_ID || 31337),
);
if (!chain) throw Error("Unsupported chain");
const remote = chain.id !== 31337;
const base = (process.env.VITE_NODE_URL || "http://127.0.0.1:6751").replace(
  /\/$/,
  "",
);
const url =
  process.env.VITE_RPC_URL ||
  (remote ? chain.rpcUrls.default.http[0] : base + "/anvil");
if (remote && (!base.startsWith("https://") || !url.startsWith("https://")))
  throw Error("Public networks require HTTPS");
const submit = process.argv.includes("--submit");
const once = process.argv.includes("--once");
const rpc = createPublicClient({ chain, transport: http(url) });
if ((await rpc.getChainId()) !== chain.id) throw Error("Unexpected network");
const abi = parseAbi([
  "function addInput(address,bytes) returns(bytes32)",
  "function getInputBox() view returns(address)",
  "function balanceOf(address) view returns(uint256)",
  "function wasOutputExecuted(uint256) view returns(bool)",
]);
const read = (address, functionName, ...args) =>
  rpc.readContract({ address, abi, functionName, args });
const inputBox = await read(app, "getInputBox");
if (inputBox.toLowerCase() !== networks.inputBox)
  throw Error("Unexpected InputBox");
let wallet, account;
if (submit) {
  if (
    remote &&
    (!process.env.KEEPER_RPC || !isAddress(process.env.KEEPER_ACCOUNT || ""))
  )
    throw Error("Configure a dedicated signer RPC and KEEPER_ACCOUNT");
  if (
    !remote &&
    !/anvil/i.test(await rpc.request({ method: "web3_clientVersion" }))
  )
    throw Error("Expected local Anvil");
  wallet = createWalletClient({
    chain,
    transport: http(process.env.KEEPER_RPC || url),
  });
  if ((await wallet.getChainId()) !== chain.id)
    throw Error("Wrong signing network");
  account = process.env.KEEPER_ACCOUNT || (await wallet.getAddresses())[8];
}
async function inspect(body) {
  const response = await fetch(base + "/inspect/" + app, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("Inspect failed " + response.status);
  const data = JSON.parse(
    hexToString((await response.json()).reports[0].payload),
  );
  if (data.error) throw Error(data.error);
  return data;
}
async function reconcile(token) {
  const totals = await inspect("@accounting");
  let outstanding = 0n,
    waiting = 0;
  const blockNumber = await rpc.getBlockNumber();
  for (let page = 0; ; page++) {
    const records = await inspect("@outputs/" + page);
    for (const { output, amount } of records) {
      const executed = await rpc.readContract({
        address: app,
        abi,
        functionName: "wasOutputExecuted",
        args: [BigInt(output)],
        blockNumber,
      });
      if (!executed) {
        outstanding += BigInt(amount);
        waiting++;
      }
    }
    if (records.length < 50) break;
  }
  const custody = await rpc.readContract({
    address: token,
    abi,
    functionName: "balanceOf",
    args: [app],
    blockNumber,
  });
  const expected =
    BigInt(totals.available) +
    BigInt(totals.profit) +
    BigInt(totals.locked) +
    outstanding;
  console.log("Accounting in token base units", {
    ...totals,
    custody,
    expected,
    waiting,
    outstanding,
  });
  if (BigInt(totals.difference) !== 0n || expected !== custody)
    throw Error(
      "Reconciliation mismatch. Check pending deposits, direct transfers and node lag before investigating a deficit.",
    );
}
const sent = new Map();
let checked = 0;
async function tick() {
  const block = await rpc.getBlock();
  const visible = new Set();
  let assets;
  for (let page = 0; ; page++) {
    const view = await inspect("?" + JSON.stringify({ page }));
    assets = view.assets;
    if (
      assets.chain !== chain.id ||
      assets.portal !== networks.portal ||
      (remote &&
        assets.token !==
          (chain.id === 1 ? networks.mainnet : networks.testnet).token)
    )
      throw Error("Application chain mismatch");
    for (const g of view.games) {
      if (!g.deadline) continue;
      const key = g.id + "/" + g.turn;
      visible.add(key);
      if (g.phase === "audit")
        console.log("Awaiting moderator", g.id, g.deadline);
      if (BigInt(g.deadline) > block.timestamp) continue;
      if (!submit) {
        console.log("Timeout due", key);
        continue;
      }
      if (Date.now() - (sent.get(key) || 0) < 120000) continue;
      const command = {
        version: 1,
        game: g.id,
        turn: g.turn,
        action: "timeout",
      };
      const hash = await wallet.writeContract({
        account,
        address: inputBox,
        abi,
        functionName: "addInput",
        args: [app, stringToHex(JSON.stringify(command))],
      });
      sent.set(key, Date.now());
      console.log("Timeout submitted", key, hash);
    }
    if ((page + 1) * view.pageSize >= view.total) break;
  }
  for (const key of sent.keys()) if (!visible.has(key)) sent.delete(key);
  if (Date.now() - checked > 60000) {
    checked = Date.now();
    await reconcile(assets.token);
  }
}
do {
  try {
    await tick();
  } catch (error) {
    console.error("Keeper warning", error.shortMessage || error.message);
    if (once) process.exitCode = 1;
  }
  if (!once) await pause(6000);
} while (!once);
