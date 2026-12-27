// Read-only reporting for a specified cohort. Only include accepted game inputs.
import {
  createPublicClient,
  hexToString,
  http,
  isAddress,
  parseAbiItem,
  parseEventLogs,
  toHex,
} from "viem";
import networks from "../tokens/networks.json" with { type: "json" };
import { readArchive } from "./archive.ts";

const [, , application, ...ids] = process.argv;
const rooms = [...new Set(ids)];
if (
  !isAddress(application) ||
  !rooms.length ||
  rooms.some((id) => !/^[a-z0-9-]{1,32}$/.test(id))
)
  throw Error("Use ./start metrics APP ROOM [ROOM ...]");
const chain = Number(process.env.VITE_CHAIN_ID || 31337);
const base = (process.env.VITE_NODE_URL || "http://127.0.0.1:6751").replace(
  /\/$/,
  "",
);
const url = process.env.VITE_RPC_URL || base + "/anvil";
if (
  ![31337, 1, 11155111].includes(chain) ||
  (chain !== 31337 &&
    (!base.startsWith("https://") ||
      !process.env.VITE_RPC_URL?.startsWith("https://")))
)
  throw Error("Check chain and HTTPS endpoints");
const rpc = createPublicClient({ transport: http(url) });
if ((await rpc.getChainId()) !== chain) throw Error("Network mismatch");
const abi = [
  parseAbiItem(
    "event InputAdded(address indexed appContract,uint256 indexed index,bytes input)",
  ),
];
async function post(path, body, type) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": type },
    body,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Node request failed");
  return res.json();
}
async function measure(id) {
  const res = await post(
    "/inspect/" + application,
    id,
    "application/octet-stream",
  );
  const view = JSON.parse(hexToString(res.reports[0].payload));
  const g = view.settled ? await readArchive(base, application, view) : view;
  if (g.id !== id) throw Error("Room mismatch");
  const indices = new Set(g.history.map((e) => e.index));
  if (g.result.status) indices.add(g.result.index);
  let wei = 0n,
    gas = 0n;
  const transactions = new Set();
  for (const index of indices) {
    const { result } = await post(
      "/rpc",
      JSON.stringify({
        id: 1,
        jsonrpc: "2.0",
        method: "cartesi_getInput",
        params: { application, input_index: toHex(index) },
      }),
      "application/json",
    );
    const input = result?.data;
    if (input?.status !== "ACCEPTED" || BigInt(input.index) !== BigInt(index))
      throw Error("Unexpected input " + index);
    const tx = await rpc.getTransactionReceipt({
      hash: input.transaction_hash,
    });
    const logs = parseEventLogs({ abi, logs: tx.logs });
    if (
      tx.status !== "success" ||
      !logs.some(
        (e) =>
          e.address.toLowerCase() === networks.inputBox &&
          e.args.appContract.toLowerCase() === application.toLowerCase() &&
          e.args.index === BigInt(index),
      )
    )
      throw Error("Unmatched receipt " + index);
    if (!transactions.has(tx.transactionHash)) {
      transactions.add(tx.transactionHash);
      wei += tx.gasUsed * tx.effectiveGasPrice;
      gas += tx.gasUsed;
    }
  }
  return {
    id,
    capacity: g.capacity,
    status: g.result.status || "active",
    inputs: indices.size,
    transactions: transactions.size,
    gas: String(gas),
    wei: String(wei),
  };
}
const matches = [];
for (const id of rooms) matches.push(await measure(id));
const settled = matches.filter((r) => r.status !== "active").length;
const verified = matches.filter((r) => r.status === "verified").length;
console.log(
  JSON.stringify(
    {
      chain,
      application,
      matches,
      settled,
      verified,
      verifiedFraction: verified / matches.length,
    },
    null,
    2,
  ),
);
