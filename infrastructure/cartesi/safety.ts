import {
  decodeFunctionData,
  hexToString,
  parseAbi,
  toHex,
  type Hex,
} from "viem";
import { app, chain, nodeUrl, remote } from "../deployment/deployment";
import { rpc } from "../wallet/client";
import { discardRoom } from "../sessions/signers";

export async function checkNode() {
  const res = await fetch(nodeUrl + "/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "cartesi_getApplication",
      params: { application: app },
    }),
  });
  const info = (await res.json()).result?.data;
  if (
    !app ||
    info?.iapplication_address?.toLowerCase() !== app.toLowerCase() ||
    info.status !== "OK" ||
    !info.enabled
  )
    throw Error("Game node unavailable");
  const head = await rpc.getBlock();
  if (remote && Math.abs(Date.now() / 1000 - Number(head.timestamp)) > 90)
    throw Error("Stale Ethereum block or incorrect device clock");
  const lag = Number(head.number - BigInt(info.last_input_check_block));
  if (!Number.isSafeInteger(lag) || lag > (remote ? 3 : 30))
    throw Error("Game node is " + lag + " blocks behind");
  return Math.max(lag, 0);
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
  const receipt = await fetch(nodeUrl + "/inspect/" + app, {
    method: "POST",
    body: room,
    headers: { "Content-Type": "application/octet-stream" },
    signal: AbortSignal.timeout(8000),
  });
  const { settled, output } = JSON.parse(
    hexToString((await receipt.json()).reports[0].payload),
  );
  if (!settled || !Number.isSafeInteger(output) || output < 0) return;
  const res = await fetch(nodeUrl + "/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "cartesi_getOutput",
      params: { application: app, output_index: toHex(BigInt(output)) },
    }),
  });
  const record = (await res.json()).result?.data;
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
