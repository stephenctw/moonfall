import { useEffect, useState } from "react";
import { entries, sync, pendingTx } from "./transactions";
export function Transactions({ who }: { who: string }) {
  const [rows, display] = useState(entries);
  useEffect(() => {
    let active = true,
      timer: number,
      cursor = 0;
    const refresh = () => display(entries());
    async function tick() {
      const items = entries().filter((tx) => tx.who === who && pendingTx(tx));
      if (items.length) {
        const next = items[cursor++ % items.length];
        await Promise.allSettled([...new Set([next, items[0]])].map(sync));
      }
      if (active) timer = window.setTimeout(tick, 5000);
    }
    tick();
    window.addEventListener("moonfall-tx", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("moonfall-tx", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [who]);
  const mine = rows.filter((tx) => tx.who === who);
  if (!mine.length) return null;
  return (
    <details>
      <summary>
        Wallet activity · {mine[0].label} · {mine[0].stage}
      </summary>
      {mine.map((tx) => (
        <p key={tx.hash}>
          {tx.label} · {tx.stage} ·{" "}
          <code title={tx.hash}>{tx.hash.slice(0, 10)}…</code>
        </p>
      ))}
    </details>
  );
}
