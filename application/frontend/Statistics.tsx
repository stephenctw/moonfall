import { translate } from "./messages";
import { usePolling } from "./usePolling";
import { useState } from "react";
import { formatEther } from "viem";
import {
  app,
  chain,
  token,
  unit,
} from "../../infrastructure/deployment/deployment";
import { inspect } from "../../infrastructure/cartesi/network";
import { useChinese } from "./Language";

type Counts = {
  settled: number;
  active: number;
  verified: number;
  pack: number;
  challenged: number;
  challenges: number;
  fees: string;
  returns: string;
  vouchers: number;
  issued: string;
};

export function Statistics() {
  const zh = useChinese();
  const [open, toggle] = useState(false);
  const [stats, show] = useState<Counts>();
  const [error, warn] = useState(false);
  const [cost, setCost] = useState("");
  usePolling(
    open && app ? "statistics" : null,
    30000,
    async (signal) => {
      const data = await inspect("@statistics", undefined, undefined, signal);
      if (data.chain !== chain.id || data.token !== token.toLowerCase())
        throw Error();
      return data as Counts;
    },
    (data) => {
      show(data);
      warn(false);
    },
    () => warn(true),
  );
  const valid = /^\d{1,24}$/.test(cost);
  return (
    <details className="journey" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{translate(zh, "Game statistics and hosting costs")}</summary>
      {error ? (
        <p role="status">
          {translate(zh, "Statistics unavailable on this node.")}
        </p>
      ) : stats ? (
        <>
          <p>
            {chain.name} ·{" "}
            {translate(
              zh,
              "Deployment totals from Cartesi, refreshed every 30 seconds. Subject to finality.",
            )}
          </p>
          <dl className="score-grid">
            {[
              [translate(zh, "Active"), stats.active],
              [translate(zh, "Settled"), stats.settled],
              [translate(zh, "Verified"), stats.verified],
              [translate(zh, "Pack settled"), stats.pack],
              [translate(zh, "Games challenged"), stats.challenged],
              [translate(zh, "In-game challenges"), stats.challenges],
              [translate(zh, "Seat returns"), stats.returns + " " + unit],
              [translate(zh, "Host revenue"), stats.fees + " " + unit],
              [translate(zh, "Vouchers issued"), stats.vouchers],
              [
                translate(zh, "Withdrawal requests"),
                formatEther(BigInt(stats.issued)) + " " + unit,
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p>
            {translate(
              zh,
              "Returns include stakes. Vouchers can still be awaiting execution.",
            )}
          </p>
          <GasReport />
          <label>
            {translate(zh, "Total hosting, validator and gas costs")} ({unit})
            <input
              inputMode="numeric"
              maxLength={24}
              placeholder="0"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          </label>
          {valid ? (
            <output>
              {translate(zh, "Estimated operating result")} ·{" "}
              {String(BigInt(stats.fees) - BigInt(cost))} {unit}
            </output>
          ) : cost ? (
            <p>{translate(zh, "Enter whole tokens, zero or more.")}</p>
          ) : null}
        </>
      ) : (
        <p>{translate(zh, "Loading…")}</p>
      )}
    </details>
  );
}

function GasReport() {
  const zh = useChinese();
  const [sample, set] = useState<{
    rooms: number;
    transactions: number;
    wei: bigint;
  }>();
  const [invalid, warn] = useState(false);
  async function load(file?: File) {
    set(undefined);
    warn(false);
    if (!file) return;
    try {
      if (file.size > 2000000) throw Error();
      const data = JSON.parse(await file.text());
      if (
        data.chain !== chain.id ||
        data.application.toLowerCase() !== app?.toLowerCase() ||
        !Array.isArray(data.matches) ||
        !data.matches.length
      )
        throw Error();
      const ids = new Set<string>();
      let wei = 0n,
        transactions = 0;
      for (const match of data.matches) {
        if (
          typeof match.id !== "string" ||
          !/^[a-z0-9-]{1,32}$/.test(match.id) ||
          ids.has(match.id) ||
          typeof match.wei !== "string" ||
          !/^\d{1,78}$/.test(match.wei) ||
          !Number.isSafeInteger(match.transactions) ||
          match.transactions < 0
        )
          throw Error();
        ids.add(match.id);
        wei += BigInt(match.wei);
        transactions += match.transactions;
      }
      if (!Number.isSafeInteger(transactions)) throw Error();
      set({ rooms: ids.size, transactions, wei });
    } catch {
      warn(true);
    }
  }
  return (
    <details>
      <summary>{translate(zh, "Analyze gas sample")}</summary>
      <p>
        {translate(
          zh,
          "Load a local metrics report. These sample totals rely on the file and do not recheck receipts.",
        )}
      </p>
      <code>./start metrics {app} ROOM &gt; gas.json</code>
      <input
        type="file"
        aria-label={translate(zh, "Gas report")}
        accept=".json"
        onChange={(e) => void load(e.currentTarget.files?.[0])}
      />
      {invalid && (
        <p role="alert">
          {translate(zh, "Choose a valid report for this deployment.")}
        </p>
      )}
      {sample && (
        <p>
          {sample.rooms} {translate(zh, "rooms")} · {sample.transactions}{" "}
          {translate(zh, "transactions")} · {formatEther(sample.wei)} ETH
        </p>
      )}
    </details>
  );
}
