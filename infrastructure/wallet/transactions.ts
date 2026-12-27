import {
  parseAbi,
  parseEventLogs,
  toHex,
  type Address,
  type Hash,
  type TransactionReceipt,
} from "viem";
import { app, nodeUrl, inputBox } from "../deployment/deployment";
import { rpc } from "./client";
export type Tx = {
  hash: Hash;
  who: string;
  label: string;
  stage: string;
  sent?: number;
  minedAt?: number;
  gasWei?: string;
  index?: string;
  block?: string;
};
const store = "moonfall-tx/" + app;
export function entries(): Tx[] {
  try {
    const rows = JSON.parse(localStorage.getItem(store) || "[]");
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(
        (row) =>
          row &&
          typeof row.hash === "string" &&
          typeof row.who === "string" &&
          typeof row.label === "string" &&
          typeof row.stage === "string" &&
          (row.index === undefined || typeof row.index === "string") &&
          (row.block === undefined || typeof row.block === "string"),
      )
      .slice(0, 40);
  } catch {
    return [];
  }
}
const final = ["Finalized", "Rejected", "Reverted", "Confirmed"];
export function record(tx: Tx) {
  const rows = entries();
  const index = rows.findIndex((item) => item.hash === tx.hash);
  const existing = rows[index];
  if (existing && final.includes(existing.stage)) return;
  try {
    if (index === -1) rows.unshift({ sent: Date.now(), ...tx });
    else rows[index] = { ...existing, ...tx };
    localStorage.setItem(store, JSON.stringify(rows.slice(0, 40)));
  } catch {
    /* Storage may be disabled. */
  }
  window.dispatchEvent(new Event("moonfall-tx"));
}
export function inputEvent(receipt: TransactionReceipt) {
  const event = parseEventLogs({
    abi: parseAbi([
      "event InputAdded(address indexed appContract,uint256 indexed index,bytes input)",
    ]),
    logs: receipt.logs.filter(
      (log) => log.address.toLowerCase() === inputBox.toLowerCase(),
    ),
  }).find((e) => e.args.appContract.toLowerCase() === app?.toLowerCase());
  return event;
}
export function mined(tx: Tx, receipt: TransactionReceipt) {
  const event = inputEvent(receipt);
  record({
    ...tx,
    block: String(receipt.blockNumber),
    minedAt: Date.now(),
    gasWei: String(receipt.gasUsed * receipt.effectiveGasPrice),
    index: event?.args.index.toString(),
    stage:
      receipt.status !== "success"
        ? "Reverted"
        : event
          ? "Mined · waiting for game"
          : "Confirmed",
  });
}
export async function sync(tx: Tx) {
  if (!app || final.includes(tx.stage)) return;
  if (tx.index === undefined) {
    const receipt = await rpc.getTransactionReceipt({ hash: tx.hash });
    mined(tx, receipt);
    return;
  }
  const index = BigInt(tx.index);
  if (tx.stage !== "Accepted") {
    const response = await fetch(nodeUrl + "/rpc", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "cartesi_getInput",
        params: { application: app, input_index: toHex(index) },
      }),
    });
    const input = (await response.json()).result?.data;
    if (
      input?.transaction_hash?.toLowerCase() !== tx.hash.toLowerCase() ||
      BigInt(input.index) !== index
    )
      return;
    if (input.status === "ACCEPTED") record({ ...tx, stage: "Accepted" });
    else if (
      [
        "REJECTED",
        "EXCEPTION",
        "MACHINE_HALTED",
        "CYCLE_LIMIT_EXCEEDED",
      ].includes(input.status)
    )
      record({ ...tx, stage: "Rejected" });
    return;
  }
  const validator: Address = await rpc.readContract({
    address: app,
    abi: parseAbi([
      "function getOutputsMerkleRootValidator() view returns(address)",
    ]),
    functionName: "getOutputsMerkleRootValidator",
  });
  const ok = await rpc.readContract({
    address: validator,
    abi: parseAbi([
      "function wasInputFinalized(address,uint256,uint256) view returns(bool)",
    ]),
    functionName: "wasInputFinalized",
    args: [app, index, BigInt(tx.block!)],
  });
  if (ok) record({ ...tx, stage: "Finalized" });
}
export function pendingTx(tx: Tx) {
  return !final.includes(tx.stage);
}
