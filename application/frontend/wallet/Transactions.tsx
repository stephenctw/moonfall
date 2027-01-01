import { translate } from "../messages";
import { chain } from "../../../infrastructure/deployment/deployment";
import { formatEther } from "viem";
import { useEffect, useState } from "react";
import type { Game } from "../model";
import { useChinese } from "../Language";
import {
  delayedTurn,
  entries,
  sync,
  pendingTx,
  reconcile,
} from "../../../infrastructure/wallet/transactions";
export function Transactions({
  who,
  room,
  now,
}: {
  who: string;
  room?: Game;
  now: number;
}) {
  const zh = useChinese();
  const [error, warn] = useState("");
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
  const delayed = room && mine.find((tx) => delayedTurn(tx, room, now));
  const transfer = mine.find((tx) =>
    ["Deposit", "Approval", "Withdrawal", "Claim"].includes(tx.label),
  );
  const failed = ["Rejected", "Reverted"].includes(mine[0].stage);
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {delayed && (
        <p className="lost-link" role="alert">
          {delayed.label} ·{" "}
          {delayed.stage === "Submitted"
            ? translate(
                zh,
                "Pending on L1. Check the existing transaction in MetaMask before retrying.",
              )
            : translate(
                zh,
                "Mined on L1. Waiting for Cartesi acceptance. Do not resubmit.",
              )}{" "}
          {translate(
            zh,
            "The input timestamp determines whether the move was on time.",
          )}
        </p>
      )}
      {failed && (
        <p role="alert">
          {mine[0].label} · {mine[0].stage}. Refresh the room and check the
          current turn and balance. Retry only if the action is still due. Gas
          may have been spent.
        </p>
      )}
      {transfer && (
        <p className="journey">
          {transfer.label === "Deposit" ? "Portal deposit" : transfer.label} ·{" "}
          {transfer.stage === "Submitted"
            ? "Awaiting L1 receipt"
            : transfer.stage.startsWith("Mined")
              ? "L1 mined → InputBox #" +
                transfer.index +
                " → waiting for Cartesi"
              : transfer.stage === "Accepted" || transfer.stage === "Finalized"
                ? (transfer.label === "Deposit"
                    ? "Credited on L2"
                    : "Voucher issued") +
                  " · " +
                  transfer.stage
                : transfer.stage}
        </p>
      )}
      <details>
        <summary>
          Wallet activity · {mine[0].label} · {mine[0].stage}
        </summary>
        {mine.map((tx) => (
          <p key={tx.hash}>
            {tx.label} · {tx.stage} ·{" "}
            {tx.stage === "Submitted" && (
              <button
                className="quiet"
                onClick={() => {
                  const hash = window.prompt(
                    "Enter the mined replacement hash, or leave blank to check for a dropped transaction.",
                  );
                  if (hash === null) return;
                  if (hash && !/^0x[0-9a-f]{64}$/i.test(hash))
                    return warn("Invalid replacement hash.");
                  warn("");
                  void reconcile(
                    tx,
                    hash ? (hash as `0x${string}`) : undefined,
                  ).catch((e) => warn(String(e)));
                }}
              >
                Check replacement
              </button>
            )}
            {tx.sent && tx.minedAt && (
              <>
                Mined in {Math.max(0, (tx.minedAt - tx.sent) / 1000).toFixed(1)}
                s ·{" "}
              </>
            )}
            {tx.gasWei && /^\d+$/.test(tx.gasWei) && (
              <>{formatEther(BigInt(tx.gasWei))} ETH gas · </>
            )}
            {chain.blockExplorers?.default &&
            /^0x[0-9a-f]{64}$/i.test(tx.hash) ? (
              <a
                href={chain.blockExplorers.default.url + "/tx/" + tx.hash}
                target="_blank"
                rel="noreferrer"
              >
                View on Etherscan
              </a>
            ) : (
              <code title={tx.hash}>{tx.hash.slice(0, 10)}…</code>
            )}
          </p>
        ))}
      </details>
    </>
  );
}
