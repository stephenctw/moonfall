import { translate } from "./messages";
import { useChinese } from "./Language";
import { CartesiCredit } from "./CartesiCredit";
import { Icon } from "./Village";
import { Ambience } from "./Scene";
import { Alerts } from "./Alerts";
import { formatEther } from "viem";
import { credit } from "../../infrastructure/tokens/transfers";
import {
  app,
  remote,
  realFunds,
  unit,
} from "../../infrastructure/deployment/deployment";
import { connect } from "../../infrastructure/wallet/client";
import { demos, name } from "../../infrastructure/networking/players";

import type { PageProps } from "./App";
export function GameHeader(props: PageProps) {
  const {
    who,
    choose,
    open,
    g,
    lobby,
    offline,
    warn,
    busy,
    now,
    stale,
    disconnected,
    update,
    run,
    pending,
  } = props.connection;
  const { waiting, account, needsDeposit, registering, gap, lag } = props.rooms;
  const { pool } = props;

  const zh = useChinese();
  return (
    <>
      {" "}
      <header>
        <div className="brand-stack">
          <button className="brand" onClick={() => open("")}>
            <Icon id="moon" />
            Moonfall
          </button>
          <CartesiCredit />
        </div>
        <small className="mode">
          {remote
            ? realFunds
              ? translate(zh, "Ethereum mainnet · Real CTSI")
              : "Dave · Sepolia"
            : app
              ? "Dave · Devnet"
              : translate(zh, "Local practice")}
        </small>
        <div className="wallet">
          <Ambience />
          {who && <Alerts key={who} room={pending} now={now} open={open} />}
          {!app && who && lobby && (
            <span>
              {lobby.balances[who] ?? lobby.initial} {unit}
            </span>
          )}
          {app ? (
            <button onClick={() => run(async () => choose(await connect()))}>
              {who ? name(who) : translate(zh, "Connect MetaMask")}
            </button>
          ) : (
            <select
              disabled={busy}
              aria-label="Demo seat"
              value={who}
              onChange={(e) => {
                choose(e.target.value);
                warn("");
              }}
            >
              {demos.map((p) => (
                <option key={p} value={p}>
                  {name(p)}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>
      {app && (
        <div className="l2-strip" aria-label="L2 balance">
          {!who && pool ? (
            pool
          ) : (
            <strong>
              {translate(zh, "L2 available ·")}{" "}
              {account
                ? formatEther(credit(account, who)) + " " + unit
                : who
                  ? "Loading…"
                  : translate(zh, "Connect a wallet")}
            </strong>
          )}
          {account && (
            <>
              <span>
                {account.locked} {translate(zh, "locked")}
              </span>
              <button
                className="quiet"
                onClick={() => {
                  const panel =
                    document.querySelector<HTMLDetailsElement>("#portal");
                  if (panel) {
                    panel.open = true;
                    panel.scrollIntoView({ block: "center" });
                  }
                }}
              >
                {translate(zh, "Deposit / withdraw")}
              </button>
            </>
          )}
          {offline && <span>{translate(zh, "Last known balance")}</span>}
        </div>
      )}
      {app && registering && account && gap > 0n && (
        <article>
          <strong>
            {translate(zh, "This seat requires")} {registering.stake} {unit}.{" "}
            {translate(zh, "You have")} {formatEther(credit(account, who))}{" "}
            {zh ? "" : "available."}
          </strong>
          <button
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("moonfall-topup", { detail: formatEther(gap) }),
              )
            }
          >
            {translate(zh, "Deposit")} {formatEther(gap)} {zh ? "" : "more"}{" "}
            {unit}
          </button>
        </article>
      )}
      {gap === 0n && needsDeposit && account && !g?.keys[who] && (
        <p>
          Deposit CTSI from L1 through the Portal before registering.
          Reservations remain free.
        </p>
      )}
      {app && (
        <p className="node-state">
          {lag === undefined
            ? "Checking node sync · paid registration paused"
            : "Input scan · " +
              lag +
              " blocks behind " +
              (remote ? "Ethereum" : "Anvil")}
        </p>
      )}
      {!waiting.online && (
        <p role="status">
          {translate(
            zh,
            "Waiting room relay offline. Existing matches remain playable.",
          )}
        </p>
      )}
      {stale && !disconnected && !offline && (
        <aside role="alert" className="lost-link">
          {translate(
            zh,
            "Clock sync delayed. The countdown is estimated. Act promptly.",
          )}{" "}
          <button onClick={() => update((v) => v + 1)}>
            {translate(zh, "Resync")}
          </button>
        </aside>
      )}
      {(disconnected || offline) && (
        <aside className="lost-link" role="alert">
          {translate(
            zh,
            "Connection interrupted. Deadlines keep running. Reconnecting…",
          )}{" "}
          {offline}
          <button onClick={() => update((v) => v + 1)}>
            {translate(zh, "Refresh now")}
          </button>
        </aside>
      )}
    </>
  );
}
