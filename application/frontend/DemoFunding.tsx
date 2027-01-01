import { useChinese } from "./Language";
import { useEffect, useState } from "react";
import { formatEther, parseEther } from "viem";
import {
  fundDemo,
  fundingState,
  demoBalances,
  demoStake,
  demoAccounts,
} from "../../infrastructure/cartesi/devnet";
import { CartesiCredit } from "./CartesiCredit";
import type { Game } from "./model";

type Rows = Awaited<ReturnType<typeof fundingState>>;
const amountFor = (amount: string) =>
  /^\d{1,6}$/.test(amount) ? parseEther(amount) : 0n;

export function DemoFunding({
  capacity,
  start,
  leave,
}: {
  capacity: number;
  start: () => void;
  leave: () => void;
}) {
  const zh = useChinese();
  const [rows, set] = useState<Rows>([]);
  const [amount, edit] = useState("30000");
  const [status, show] = useState("");
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  const [pending, track] = useState<Record<string, bigint>>({});
  const missing = rows.filter((r) => r.l2 < demoStake);
  const value = amountFor(amount);
  const approved = missing.every((r) => r.allowance === value);
  const ready = rows.length === capacity && !missing.length;
  const valid = value >= demoStake && missing.every((r) => r.l1 >= value);
  const waiting = Object.keys(pending).length > 0;
  useEffect(() => {
    let active = true,
      timer: number;
    async function read() {
      try {
        const current = await fundingState(capacity);
        if (!active) return;
        set(current);
        if (waiting && current.every((r) => r.l2 >= (pending[r.who] ?? 0n))) {
          track({});
          show("Deposit credited on L2.");
        }
      } catch (e) {
        if (active) warn(String(e));
      }
      if (active && waiting) timer = window.setTimeout(read, 3000);
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [capacity, version, pending]);
  async function transact() {
    if (!valid || busy || !missing.length || waiting) return;
    warn("");
    wait(true);
    show(
      approved
        ? "Depositing through the ERC-20 Portal…"
        : "Approving the Portal on L1…",
    );
    try {
      await fundDemo(
        capacity,
        missing.map((r) => r.who),
        value,
        !approved,
      );
      if (approved) {
        track(Object.fromEntries(missing.map((r) => [r.who, r.l2 + value])));
        show("Mined on L1. Waiting for Cartesi to credit L2…");
      } else show("Approval mined. Review the transfer before depositing.");
      set(await fundingState(capacity));
    } catch (e) {
      show("");
      warn(String(e));
      set([]);
      refresh((v) => v + 1);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="demo">
      <header>
        <button disabled={busy} onClick={leave}>
          {zh ? "← 返回大廳" : "← Back to lobby"}
        </button>
        <CartesiCredit />
      </header>
      <div className="l2-strip">
        <strong>
          L2 available ·{" "}
          {rows.length
            ? formatEther(rows.reduce((sum, r) => sum + r.l2, 0n)) + " mCTSI"
            : "Loading…"}
        </strong>
        <span>{capacity} demo wallets</span>
      </div>
      <article className="fund-table">
        <small>Devnet · Anvil → Cartesi</small>
        <h1>{zh ? "為每個座位入金" : "Fund your table"}</h1>
        <p>
          {zh
            ? "每席鎖定 2,500 mCTSI。本機對局共用這些 Anvil 測試錢包。報名後隨機抽選玩家座位及身分。"
            : "Each seat locks 2,500 mCTSI. These disposable Anvil wallets are shared across local games. Roles and human seats are drawn after registration."}
        </p>
        <table>
          <thead>
            <tr>
              <th>Seat</th>
              <th>L1 wallet</th>
              <th>L2 available</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ who, l1, l2 }, i) => (
              <tr key={who}>
                <td title={who}>
                  {i + 1} · …{who.slice(-4)}
                </td>
                <td>{formatEther(l1)}</td>
                <td>
                  <strong>{formatEther(l2)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && !error && (
          <p>{zh ? "讀取餘額中…" : "Reading balances…"}</p>
        )}
        {!!missing.length && !waiting && (
          <fieldset disabled={busy}>
            <label>
              {zh
                ? "每個餘額不足座位的入金金額 · mCTSI"
                : "Deposit per underfunded seat · mCTSI"}
              <input
                inputMode="numeric"
                value={amount}
                onChange={(e) => {
                  edit(e.target.value);
                  show("");
                }}
              />
            </label>
            <p>
              {missing.length} wallets ·{" "}
              {formatEther(value * BigInt(missing.length))} mCTSI total. Each
              step sends one transaction per wallet. No real tokens.
            </p>
            {!valid && (
              <p>
                Enter a whole amount from 2,500 up to each wallet’s L1 balance.
              </p>
            )}
            <button disabled={!valid} onClick={transact}>
              {approved
                ? zh
                  ? "2 · 透過 Portal 存入"
                  : "2 · Deposit via Portal"
                : zh
                  ? "1 · 授權 Portal"
                  : "1 · Approve Portal"}
            </button>
          </fieldset>
        )}
        {status && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="bar">
          <button
            className="quiet"
            disabled={busy}
            onClick={() => {
              warn("");
              refresh((v) => v + 1);
            }}
          >
            {zh ? "更新餘額" : "Refresh balances"}
          </button>
          <button disabled={!ready || busy || waiting} onClick={start}>
            {zh ? "進入對局" : "Enter match"}
          </button>
        </div>
      </article>
    </main>
  );
}

export function DemoPool() {
  const [total, set] = useState<bigint>();
  const [error, fail] = useState(false);
  useEffect(() => {
    let active = true,
      timer: number;
    async function refresh() {
      try {
        const values = await demoBalances(await demoAccounts(9));
        if (active) {
          set(Object.values(values).reduce((n, v) => n + v, 0n));
          fail(false);
        }
      } catch {
        if (active) fail(true);
      }
      if (active) timer = window.setTimeout(refresh, 15000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  return (
    <strong>
      L2 available · 9 demo wallets ·{" "}
      {error
        ? "Unavailable"
        : total === undefined
          ? "Loading…"
          : formatEther(total) + " mCTSI"}
    </strong>
  );
}

export function DemoBalance({
  game,
  humans,
  names,
}: {
  game?: Game;
  humans: string[];
  names: Record<string, string>;
}) {
  const [balances, set] = useState<Record<string, bigint>>();
  const [stale, flag] = useState(false);
  const wallets = Object.keys(game?.keys ?? {}).join(",");
  const closed = game?.phase === "closed";
  useEffect(() => {
    if (!wallets) return;
    set(undefined);
    let active = true,
      timer: number;
    async function read() {
      try {
        const values = await demoBalances(wallets.split(","));
        if (active) {
          set(values);
          flag(false);
        }
      } catch {
        if (active) flag(true);
      }
      if (active) timer = window.setTimeout(read, 10000);
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [wallets, closed]);
  const seats = wallets ? wallets.split(",") : [];
  const loaded =
    balances && seats.every((w) => typeof balances[w] === "bigint");
  return (
    <div className="l2-strip" aria-label="L2 balance">
      <strong>L2 available</strong>
      {loaded
        ? (humans.length
            ? humans
                .map((w) => names[w] + " " + formatEther(balances[w]))
                .join(" · ")
            : "Table " +
              formatEther(seats.reduce((sum, w) => sum + balances[w], 0n))) +
          " mCTSI"
        : "Loading…"}
      {game && <span>{closed ? 0 : game.stake} locked per seat</span>}
      {stale && <span>Last known balance</span>}
    </div>
  );
}
