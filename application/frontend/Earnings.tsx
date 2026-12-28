import { formatEther } from "viem";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { entries } from "../../infrastructure/wallet/transactions";
import { useState, useEffect } from "react";
import type { Game } from "./model";

export function Earnings({
  g,
  who,
  rate,
}: {
  g: Game;
  who: string;
  rate: number;
}) {
  const [rows, set] = useState(entries);
  useEffect(() => {
    const refresh = () => set(entries());
    window.addEventListener("moonfall-tx", refresh);
    return () => window.removeEventListener("moonfall-tx", refresh);
  }, []);
  const receipts = rows.filter(
    (r) =>
      r.who === who &&
      r.label.endsWith(" · " + g.id) &&
      /^\d+$/.test(r.gasWei ?? ""),
  );
  const eth = formatEther(receipts.reduce((n, r) => n + BigInt(r.gasWei!), 0n));
  const payout = g.result.payouts[who] ?? 0;
  const net = payout - g.stake;
  return (
    <section className="journey">
      <h3>
        Your result · {net > 0 ? "+" : ""}
        {net} {unit} before gas
      </h3>
      <p>
        Stake {g.stake} · Returned {payout} · Penalty included{" "}
        {g.result.penalties?.[who] ?? 0}
      </p>
      {app && (
        <p>
          {receipts.length ? (
            <>
              Tracked gas · {eth} ETH across {receipts.length} receipts.
              Estimated net {(net - Number(eth) * rate).toFixed(2)} {unit} at{" "}
              {rate} CTSI per ETH.
            </>
          ) : (
            "No local gas receipts."
          )}{" "}
          Only this browser’s recent match transactions count. Deposits and
          withdrawals are separate.
        </p>
      )}
    </section>
  );
}
