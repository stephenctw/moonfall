import { useEffect, useState } from "react";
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
  useEffect(() => {
    if (!app || !open) return;
    let live = true,
      timer: number;
    async function refresh() {
      try {
        const data = await inspect("@statistics");
        if (data.chain !== chain.id || data.token !== token.toLowerCase())
          throw Error();
        if (live) {
          show(data);
          warn(false);
        }
      } catch {
        if (live) warn(true);
      } finally {
        if (live) timer = window.setTimeout(refresh, 30000);
      }
    }
    void refresh();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open]);
  const valid = /^\d{1,24}$/.test(cost);
  return (
    <details className="journey" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        {zh ? "全站統計與營運試算" : "Game statistics and hosting costs"}
      </summary>
      {error ? (
        <p role="status">
          {zh ? "無法取得統計。" : "Statistics unavailable on this node."}
        </p>
      ) : stats ? (
        <>
          <p>
            {chain.name} ·{" "}
            {zh
              ? "此應用的累計數據，每 30 秒更新。尚待鏈上確認。"
              : "Deployment totals from Cartesi, refreshed every 30 seconds. Subject to finality."}
          </p>
          <dl className="score-grid">
            {[
              [zh ? "進行中" : "Active", stats.active],
              [zh ? "已結算" : "Settled", stats.settled],
              [zh ? "驗證通過" : "Verified", stats.verified],
              [zh ? "九人局已結算" : "Pack settled", stats.pack],
              [zh ? "被挑戰的對局" : "Games challenged", stats.challenged],
              [zh ? "遊戲內挑戰" : "In-game challenges", stats.challenges],
              [
                zh ? "玩家與主持人回款" : "Seat returns",
                stats.returns + " " + unit,
              ],
              [zh ? "累計主機費" : "Host revenue", stats.fees + " " + unit],
              [zh ? "提領憑證數量" : "Vouchers issued", stats.vouchers],
              [
                zh ? "已開立提領金額" : "Withdrawal requests",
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
            {zh
              ? "回款包含本金，憑證可能尚未執行。"
              : "Returns include stakes. Vouchers can still be awaiting execution."}
          </p>
          <GasReport />
          <label>
            {zh
              ? "累計主機、驗證及手續費成本"
              : "Total hosting, validator and gas costs"}{" "}
            ({unit})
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
              {zh ? "預估營運損益" : "Estimated operating result"} ·{" "}
              {String(BigInt(stats.fees) - BigInt(cost))} {unit}
            </output>
          ) : cost ? (
            <p>{zh ? "請輸入非負整數" : "Enter whole tokens, zero or more."}</p>
          ) : null}
        </>
      ) : (
        <p>{zh ? "載入中…" : "Loading…"}</p>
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
      <summary>{zh ? "分析樣本手續費" : "Analyze gas sample"}</summary>
      <p>
        {zh
          ? "載入本地 metrics 報表。此處僅加總報表，不重新驗證收據。"
          : "Load a local metrics report. These sample totals rely on the file and do not recheck receipts."}
      </p>
      <code>./start metrics {app} ROOM &gt; gas.json</code>
      <input
        type="file"
        aria-label={zh ? "手續費報表" : "Gas report"}
        accept=".json"
        onChange={(e) => void load(e.currentTarget.files?.[0])}
      />
      {invalid && (
        <p role="alert">
          {zh
            ? "請選擇此部署的有效報表。"
            : "Choose a valid report for this deployment."}
        </p>
      )}
      {sample && (
        <p>
          {sample.rooms} {zh ? "局" : "rooms"} · {sample.transactions}{" "}
          {zh ? "筆交易" : "transactions"} · {formatEther(sample.wei)} ETH
        </p>
      )}
    </details>
  );
}
