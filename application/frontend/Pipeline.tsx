import { useEffect, useState } from "react";
import { useChinese } from "./Language";
import { formatEther, parseAbi, parseAbiItem, toHex } from "viem";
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
  const zh = useChinese();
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
        {zh ? "追蹤行動" : "Follow an action"}
        <select value={choice} onChange={(e) => set(e.target.value)}>
          <option value="">Latest · {current && events.at(-1)?.action}</option>
          {events.map((e, i) => (
            <option value={i} key={i}>
              #{e.index} · {e.action}
            </option>
          ))}
        </select>
      </label>
      <p>
        {zh
          ? "追蹤選取的輸入。重播與 Dave 的狀態適用於整局，提領為另一筆請求。"
          : "Follow the selected input. Replay and Dave track the whole match. A withdrawal is a separate request."}
      </p>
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
        <li>
          Dave · {chain || (zh ? "等待結算" : "Waiting for settlement")}
          {g.result.status && <Tournament key={g.id} index={g.result.index} />}
        </li>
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

async function readTournament(index: number) {
  const blockNumber = await rpc.getBlockNumber({ cacheTime: 0 });
  const abi = parseAbi([
    "function getOutputsMerkleRootValidator() view returns(address)",
    "function getCurrentSealedEpoch() view returns(uint256,uint256,uint256,address,bool,uint256,bytes32,bytes32)",
    "function getMatchCreatedCount() view returns(uint256)",
  ]);
  const address = await rpc.readContract({
    abi,
    address: app!,
    functionName: "getOutputsMerkleRootValidator",
    blockNumber,
  });
  const [epoch, start, end, tournament, staged] = await rpc.readContract({
    abi,
    address,
    functionName: "getCurrentSealedEpoch",
    blockNumber,
  });
  if (BigInt(index) < start || BigInt(index) >= end) return null;
  const fromBlock = blockNumber > 999n ? blockNumber - 999n : 0n;
  const [matches, logs] = await Promise.all([
    rpc.readContract({
      abi,
      address: tournament,
      functionName: "getMatchCreatedCount",
      blockNumber,
    }),
    rpc.getLogs({
      address: tournament,
      fromBlock,
      toBlock: blockNumber,
      strict: true,
      event: parseAbiItem(
        "event CommitmentJoined(bytes32 indexed commitment, bytes32 finalStateHash,address indexed submitter)",
      ),
    }),
  ]);
  return { blockNumber, fromBlock, epoch, matches, staged, tournament, logs };
}
function Tournament({ index }: { index: number }) {
  const zh = useChinese();
  const [open, toggle] = useState(false);
  const [view, set] = useState<Awaited<ReturnType<typeof readTournament>>>();
  const [error, warn] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true,
      timer: number;
    async function load() {
      try {
        const data = await readTournament(index);
        if (active) {
          set(data);
          warn(false);
        }
      } catch {
        if (active) warn(true);
      } finally {
        if (active) timer = window.setTimeout(load, 15000);
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, index]);
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{zh ? "Dave 即時驗證" : "Live Dave tournament"}</summary>
      {error ? (
        <p>{zh ? "目前無法讀取驗證資料。" : "Tournament data unavailable."}</p>
      ) : view === undefined ? (
        <p>{zh ? "讀取中…" : "Checking…"}</p>
      ) : view === null ? (
        <p>
          {zh
            ? "此局結算不在當前封存的驗證週期。"
            : "This settlement is outside the currently sealed epoch."}
        </p>
      ) : (
        <>
          <h3>
            Epoch {String(view.epoch)} · {String(view.matches)}{" "}
            {zh ? "場驗證對局" : "matches created"}
          </h3>
          <code>{view.tournament}</code>
          <p>
            {view.staged
              ? zh
                ? "等待接受"
                : "Claim staged"
              : zh
                ? "驗證中"
                : "Open"}{" "}
            · {zh ? "區塊" : "Blocks"} {String(view.fromBlock)}–
            {String(view.blockNumber)}
          </p>
          {!view.logs.length && (
            <p>
              {zh
                ? "此區間沒有新的承諾。"
                : "No commitments joined in this block range."}
            </p>
          )}
          {view.logs.map((log) => (
            <div
              className="commitment"
              key={log.transactionHash + ":" + log.logIndex}
            >
              <strong>
                {zh ? "驗證者" : "Submitter"} · {log.args.submitter}
              </strong>
              <p>
                {zh ? "承諾" : "Commitment"} · {log.args.commitment}
              </p>
              <p>
                {zh ? "最終狀態" : "Final state"} · {log.args.finalStateHash}
              </p>
            </div>
          ))}
        </>
      )}
    </details>
  );
}
