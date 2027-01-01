import {
  keccak256,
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
  turn?: number;
  sender?: Address;
  nonce?: number;
  destination?: Address;
  fingerprint?: Hash;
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
      .filter(keep);
  } catch {
    return [];
  }
}
const final = [
  "Cancelled",
  "Replaced",
  "Dropped",
  "Finalized",
  "Rejected",
  "Reverted",
  "Confirmed",
];
function keep(row: Tx, i: number) {
  return i < 40 || row.stage === "Submitted" || row.stage.startsWith("Mined");
}
export function record(tx: Tx) {
  const rows = entries();
  const index = rows.findIndex((item) => item.hash === tx.hash);
  const existing = rows[index];
  if (
    existing &&
    ["Accepted", "Mined · waiting for game"].includes(existing.stage) &&
    tx.stage === "Submitted"
  )
    return;
  if (existing && final.includes(existing.stage)) return;
  try {
    if (index === -1) rows.unshift({ sent: Date.now(), ...tx });
    else rows[index] = { ...existing, ...tx };
    localStorage.setItem(store, JSON.stringify(rows.filter(keep)));
  } catch {
    /* Storage may be disabled. */
  }
  window.dispatchEvent(new Event("moonfall-tx"));
}
export async function track(tx: Tx) {
  record(tx);
  void rpc
    .getTransaction({ hash: tx.hash })
    .then((t) => {
      const existing = entries().find((r) => r.hash === tx.hash);
      if (existing?.stage === "Submitted")
        record({
          ...existing,
          sender: t.from,
          nonce: t.nonce,
          destination: t.to ?? undefined,
          fingerprint: keccak256(t.input),
        });
    })
    .catch(() => {});
  let stopped = false;
  const receipt = await rpc.waitForTransactionReceipt({
    hash: tx.hash,
    onReplaced: ({ reason, transaction }) => {
      const stage = reason === "cancelled" ? "Cancelled" : "Replaced";
      record({ ...tx, stage });
      if (reason !== "repriced") {
        stopped = true;
        return;
      }
      tx = { ...tx, hash: transaction.hash };
      record(tx);
    },
  });
  if (stopped)
    throw Error(
      "Transaction cancelled or changed in wallet. Check the game state before retrying.",
    );
  mined(tx, receipt);
  if (receipt.status !== "success") throw Error("Transaction reverted");
}
// A replacement found after a reload must match the sender and nonce.
export async function reconcile(tx: Tx, replacement?: Hash) {
  if (
    tx.stage !== "Submitted" ||
    !entries().some((t) => t.hash === tx.hash && t.stage === "Submitted")
  )
    return;
  if (replacement) {
    if (!tx.sender || tx.nonce === undefined || !tx.fingerprint)
      throw Error(
        "No stored transaction details. Check the original in your wallet.",
      );
    const t = await rpc.getTransaction({ hash: replacement });
    if (
      t.from.toLowerCase() !== tx.sender.toLowerCase() ||
      t.nonce !== tx.nonce ||
      !t.blockHash
    )
      throw Error(
        "Expected a mined replacement with the same sender and nonce.",
      );
    const receipt = await rpc.getTransactionReceipt({ hash: replacement });
    if (tx.hash === replacement) return mined(tx, receipt);
    record({ ...tx, stage: "Replaced" });
    if (
      t.to?.toLowerCase() === tx.destination?.toLowerCase() &&
      keccak256(t.input) === tx.fingerprint
    )
      mined({ ...tx, hash: replacement }, receipt);
    return;
  }
  try {
    await rpc.getTransaction({ hash: tx.hash });
    throw Error(
      "Original transaction is still visible. Wait or speed it up in your wallet.",
    );
  } catch (e) {
    if (!(e instanceof Error) || e.name !== "TransactionNotFoundError") throw e;
  }
  if (!tx.sent || Date.now() - tx.sent < 180000)
    throw Error("Allow at least three minutes for propagation.");
  if (
    tx.sender &&
    tx.nonce !== undefined &&
    (await rpc.getTransactionCount({
      address: tx.sender,
      blockTag: "pending",
    })) > tx.nonce
  )
    throw Error("The nonce is in use. Supply the mined replacement hash.");
  if (
    window.confirm(
      "This node cannot find the transaction. Check your wallet and explorer first. Clearing the local warning cannot cancel a pending transaction. Retrying could pay twice. Clear the warning?",
    )
  )
    record({ ...tx, stage: "Dropped" });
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
export function inFlight(who: string, label: string, turn?: number) {
  return entries().some(
    (t) =>
      t.who === who &&
      t.label === label &&
      t.turn === turn &&
      (t.stage === "Submitted" || t.stage.startsWith("Mined")),
  );
}
export function pendingTx(tx: Tx) {
  return !final.includes(tx.stage);
}

// Warn about the current turn only. A prior transaction may still be awaiting
// finality long after the next turn has started.
export function delayedTurn(
  tx: Tx,
  room: { id: string; turn: number; deadline: number },
  now: number,
  wall = Date.now(),
) {
  if (
    !room.deadline ||
    tx.turn !== room.turn ||
    !tx.label.endsWith(" · " + room.id)
  )
    return false;
  if (tx.stage !== "Submitted" && !tx.stage.startsWith("Mined")) return false;
  return (
    room.deadline - now <= 30 ||
    (tx.sent !== undefined && wall - tx.sent >= 45000)
  );
}
