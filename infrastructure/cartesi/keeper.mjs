import { checkHeartbeat, checkHealth, incidents } from "./incidents.mjs";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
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
import networks from "../tokens/networks.json" with { type: "json" };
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
const monitor = process.argv.includes("--monitor");
if (monitor && submit)
  throw Error("The accounting monitor cannot submit transactions");
const once = process.argv.includes("--once");
const rpc = createPublicClient({ chain, transport: http(url) });
const abi = parseAbi([
  "function addInput(address,bytes) returns(bytes32)",
  "function getInputBox() view returns(address)",
  "function balanceOf(address) view returns(uint256)",
  "function wasOutputExecuted(uint256) view returns(bool)",
]);
const read = (address, functionName, ...args) =>
  rpc.readContract({ address, abi, functionName, args });
let inputBox, wallet, account;
async function initialize() {
  if ((await rpc.getChainId()) !== chain.id) throw Error("Unexpected network");
  inputBox = await read(app, "getInputBox");
  if (inputBox.toLowerCase() !== networks.inputBox)
    throw Error("Unexpected InputBox");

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
}
if (!monitor) await initialize();
const report = incidents({
  app,
  chain: chain.id,
  endpoint: monitor ? process.env.MOONFALL_ALERT_WEBHOOK : undefined,
});
let issue;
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
// Only cache executions observed at a finalized block. The cache is a
// performance hint for monitoring and never authorizes a game input.
const checkpoint =
  ".moonfall/claims-" + chain.id + "-" + app.toLowerCase() + ".json";
async function reconcile(token, retry = true) {
  const totals = await inspect("@accounting");
  let outstanding = 0n,
    waiting = 0;
  const finalized = await rpc.getBlock({ blockTag: "finalized" });
  const blockNumber = await rpc.getBlockNumber({ cacheTime: 0 });
  let known = new Set();
  if (remote) {
    try {
      const saved = JSON.parse(readFileSync(checkpoint, "utf8"));
      const old = await rpc.getBlock({ blockNumber: BigInt(saved.number) });
      if (old.hash === saved.hash && old.number <= finalized.number)
        known = new Set(saved.outputs);
    } catch {
      /* The first check or a cache miss scans every output. */
    }
  }
  let scanned = 0n;
  const executedAt = (output, blockNumber) =>
    rpc.readContract({
      address: app,
      abi,
      functionName: "wasOutputExecuted",
      args: [BigInt(output)],
      blockNumber,
    });
  for (let page = 0; ; page++) {
    const records = await inspect("@outputs/" + page);
    for (const { output, amount } of records) {
      scanned += BigInt(amount);
      if (known.has(output)) continue;
      if (!(await executedAt(output, blockNumber))) {
        outstanding += BigInt(amount);
        waiting++;
      } else if (remote && (await executedAt(output, finalized.number)))
        known.add(output);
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
  if (
    scanned !== BigInt(totals.issued) ||
    BigInt(totals.difference) !== 0n ||
    expected !== custody
  ) {
    // L1 custody, guest totals and paginated vouchers can move between reads.
    // Retry the whole scan with a fresh head before reporting a discrepancy.
    if (retry) {
      console.warn("Rechecking custody against a fresh snapshot");
      await pause(1000);
      return reconcile(token, false);
    }
    issue = "custody_mismatch";
    throw Error(
      "Reconciliation mismatch. Check pending deposits, direct transfers and node lag before investigating a deficit.",
    );
  }
  if (remote) {
    mkdirSync(".moonfall", { recursive: true });
    const tmp = checkpoint + "." + process.pid;
    writeFileSync(
      tmp,
      JSON.stringify({
        number: String(finalized.number),
        hash: finalized.hash,
        outputs: [...known],
      }),
    );
    renameSync(tmp, checkpoint);
  }
}
const sent = new Map();

async function tick() {
  issue = "network";
  if (monitor) await initialize();
  const block = await rpc.getBlock();
  if (monitor) {
    issue = "node_health";
    console.log(
      "Input scan lag in blocks",
      await checkHealth({ app, block, base, remote }),
    );
  }
  issue = "application";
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
    if (monitor) {
      issue = "accounting_scan";
      await reconcile(assets.token);
      const heartbeat = process.env.MOONFALL_VALIDATOR_HEARTBEAT;
      if (heartbeat) {
        issue = "validator_heartbeat";
        checkHeartbeat(heartbeat);
      }
      return;
    }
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
  if (once && !submit) await reconcile(assets.token);
}
do {
  try {
    await tick();
    if (monitor) await report(null);
    if (!once)
      console.log(
        JSON.stringify({
          service: monitor ? "monitor" : "keeper",
          chain: chain.id,
          app,
          status: "heartbeat",
          at: new Date().toISOString(),
        }),
      );
  } catch (error) {
    if (monitor) {
      console.error("Monitor warning", issue);
      await report(issue);
    } else console.error("Keeper warning", error.shortMessage || error.message);
    if (once) process.exitCode = 1;
  }
  if (!once) await pause(monitor ? 60000 : 6000);
} while (!once);
