import { createCartesiClient, checkHealth } from "./client.ts";
import { decodeFunctionData, hexToString, parseAbi, type Hex } from "viem";
import { app, chain, nodeUrl, remote } from "../deployment/deployment";
import { rpc } from "../wallet/client";
import { discardRoom } from "../sessions/signers";

export async function checkNode() {
  if (!app) throw Error("Game node unavailable");
  return checkHealth({
    app,
    base: nodeUrl,
    remote,
    block: await rpc.getBlock(),
  });
}

const noticeAbi = parseAbi(["function Notice(bytes)"]);
const proofAbi = parseAbi([
  "function validateOutput(bytes,(uint64,bytes32[])) view",
]);
const checked = new Map<string, number>();
// Inspection may suggest a cleanup candidate. Only finalized, proven notice
// bytes for that room may authorize deletion, after a further recovery day.
export async function retainUntilFinal(room: string) {
  if (!app || !room.match(/^[a-z0-9-]{1,32}$/)) return;
  const now = Date.now();
  if (now - (checked.get(room) ?? 0) < 60000) return;
  checked.set(room, now);
  const key = ["moonfall-final", chain.id, app, room].join("/");
  const client = createCartesiClient(nodeUrl, app);
  const { settled, output } = await client.inspect(room);
  if (!settled || !Number.isSafeInteger(output) || output < 0) return;
  const record = await client.getOutput(output);
  if (
    !record?.output_hashes_siblings?.length ||
    BigInt(record.index) !== BigInt(output)
  )
    return;
  const data: Hex = record.raw_data;
  const {
    args: [payload],
  } = decodeFunctionData({ abi: noticeAbi, data });
  const notice = JSON.parse(hexToString(payload));
  if (
    notice.game !== room ||
    !notice.result?.credited ||
    !notice.replay ||
    JSON.parse(notice.replay).id !== room
  )
    return;
  if ((await rpc.getChainId()) !== chain.id) return;
  const head = await rpc.getBlock({ blockTag: "finalized" });
  if (
    !head.number ||
    !(await rpc.getCode({ address: app, blockNumber: head.number }))
  )
    return;
  await rpc.readContract({
    address: app,
    abi: proofAbi,
    functionName: "validateOutput",
    args: [data, [BigInt(output), record.output_hashes_siblings]],
    blockNumber: head.number,
  });
  const first = Number(localStorage.getItem(key));
  if (!first || first > now) localStorage.setItem(key, String(now));
  else if (now - first >= 86400000) {
    discardRoom(room);
    localStorage.removeItem(key);
    checked.delete(room);
  }
}
