import { useEffect, useState } from "react";
import { formatEther, parseAbi, toHex } from "viem";
import {
  app,
  nodeUrl,
  chain as network,
} from "../../infrastructure/deployment/deployment";
import { rpc } from "../../infrastructure/wallet/client";
import { inputEvent } from "../../infrastructure/wallet/transactions";
import type { Game, Lobby } from "./model";

async function receipt(index: number, signal: AbortSignal) {
  const response = await fetch(nodeUrl + "/rpc", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "cartesi_getInput",
      params: { application: app, input_index: toHex(index) },
    }),
  });
  const item = (await response.json()).result?.data;
  if (!item || BigInt(item.index) !== BigInt(index)) throw Error();
  const tx = await rpc.getTransactionReceipt({ hash: item.transaction_hash });
  if (tx.status !== "success" || inputEvent(tx)?.args.index !== BigInt(index))
    throw Error();
  return {
    hash: tx.transactionHash,
    block: String(tx.blockNumber),
    gas: formatEther(tx.gasUsed * tx.effectiveGasPrice),
    status: String(item.status),
    epoch: Number(item.epoch_index),
  };
}
type Withdrawal = Lobby["withdrawals"][string][number];
function Voucher({ item }: { item: Withdrawal }) {
  const [status, set] = useState("Checking execution…");
  useEffect(() => {
    let active = true;
    const poll = () =>
      rpc
        .readContract({
          address: app!,
          abi: parseAbi([
            "function wasOutputExecuted(uint256) view returns(bool)",
          ]),
          functionName: "wasOutputExecuted",
          args: [BigInt(item.output)],
        })
        .then((done) => {
          if (active) set(done ? "Executed" : "Unclaimed");
        })
        .catch(() => {
          if (active) set("Execution unavailable");
        });
    void poll();
    const timer = setInterval(poll, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [item.output]);
  return (
    <>
      Wallet withdrawal · Input #{item.input} → Voucher #{item.output} ·{" "}
      {status}
    </>
  );
}
export function Pipeline({
  g,
  chain,
  withdrawal,
}: {
  g: Game;
  chain?: string;
  withdrawal?: Withdrawal;
}) {
  const [choice, set] = useState("");
  const events = g.history.map((e) => ({ index: e.index, action: e.action }));
  if (g.result.status)
    events.push({ index: g.result.index, action: "Settlement" });
  const current = events[Number(choice || events.length - 1)];
  const index = current?.index;
  const [data, show] = useState<Awaited<ReturnType<typeof receipt>>>();
  const [error, warn] = useState(false);
  useEffect(() => {
    show(undefined);
    warn(false);
    if (index === undefined) return;
    const controller = new AbortController();
    receipt(index, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) show(r);
      })
      .catch(() => {
        if (!controller.signal.aborted) warn(true);
      });
    return () => controller.abort();
  }, [index]);
  return (
    <section className="pipeline">
      <label>
        Follow an action
        <select value={choice} onChange={(e) => set(e.target.value)}>
          <option value="">Latest · {current && events.at(-1)?.action}</option>
          {events.map((e, i) => (
            <option value={i} key={i}>
              #{e.index} · {e.action}
            </option>
          ))}
        </select>
      </label>
      <ol>
        <li>
          InputBox #{index} ·{" "}
          {data
            ? "Mined in block " + data.block
            : error
              ? "Receipt unavailable"
              : "Checking receipt…"}
          {data && (
            <>
              <br />
              <code>{data.hash}</code>
              {network.blockExplorers?.default && (
                <a
                  href={network.blockExplorers.default.url + "/tx/" + data.hash}
                  target="_blank"
                  rel="noreferrer"
                >
                  View on Etherscan
                </a>
              )}
              <br />
              {data.gas} ETH gas
            </>
          )}
        </li>
        <li>
          Cartesi ·{" "}
          {data
            ? data.status + " · Epoch " + data.epoch
            : "Awaiting input details"}
        </li>
        <li>Python replay · {g.result.status || "Waiting for audit"}</li>
        <li>Dave · {chain || "Waiting for settlement"}</li>
        <li>
          {withdrawal ? (
            <Voucher item={withdrawal} />
          ) : (
            "Withdrawals are separate wallet requests. Each creates its own voucher."
          )}
        </li>
      </ol>
    </section>
  );
}
