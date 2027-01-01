import { translate } from "./messages";
import type { Action } from "./model";
import { useChinese, localMessage } from "./Language";
import { useEffect, useState } from "react";
import { automaticPayload, labels, type Automatic } from "./automatic";
import { type Game } from "./model";
import { app } from "../../infrastructure/deployment/deployment";
import { inFlight } from "../../infrastructure/wallet/transactions";
import { sessionFor } from "../../infrastructure/sessions/signers";

// A room can be reopened while its InputBox transaction is still being
// processed. Persist the attempt so a poll or remount cannot resubmit it.
export function AutomaticAction({
  g,
  who,
  busy,
  action,
  play,
}: {
  g: Game;
  who: string;
  busy: boolean;
  action: Automatic;
  play: (action: Action, value?: unknown) => Promise<boolean>;
}) {
  const key = ["moonfall-setup", app, g.id, g.keys[who], g.turn, action].join(
    "/",
  );
  const [state, change] = useState<
    "ready" | "requesting" | "pending" | "retry"
  >("ready");
  async function submit() {
    const automatic = state === "ready";
    async function run() {
      if (automatic && localStorage.getItem(key)) {
        change("retry");
        return;
      }
      await send();
    }
    if (!navigator.locks) return run();
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock) {
        change("retry");
        return;
      }
      await run();
    });
  }
  async function send() {
    if (busy || state === "requesting" || state === "pending") return;
    change("requesting");
    localStorage.setItem(key, "requested");
    const ok = await play(action, automaticPayload(g, who, action));
    change(ok ? "pending" : "retry");
  }
  useEffect(() => {
    if (busy || state !== "ready") return;
    if (localStorage.getItem(key)) change("retry");
    else void submit();
  }, [key, state, busy]);
  useEffect(() => {
    if (state !== "pending") return;
    const timer = setTimeout(() => change("retry"), 30000);
    return () => clearTimeout(timer);
  }, [state]);
  const zh = useChinese();
  const label = localMessage(labels[action], zh);
  if (state === "retry" && app && inFlight(who, action + " · " + g.id, g.turn))
    return (
      <p role="status">
        {zh
          ? `等待「${label}」交易確認。請檢查錢包紀錄。`
          : `Waiting for the existing ${label} transaction. Check Wallet activity.`}
      </p>
    );
  if (state === "retry")
    return (
      <>
        <p>
          {zh
            ? `重試前請檢查是否已送出「${label}」交易。`
            : `Check for an existing ${label} transaction before retrying.`}
        </p>
        <button onClick={submit}>
          {translate(zh, "Retry ")}
          {label}
        </button>
      </>
    );
  return (
    <p role="status">
      {state === "pending"
        ? localMessage("Waiting for game state…", zh)
        : app && !sessionFor(g, who)
          ? zh
            ? `請在 MetaMask 確認「${label}」。`
            : "Approve " + label + " in MetaMask."
          : zh
            ? `正在送出「${label}」…`
            : "Submitting " + label + "…"}
    </p>
  );
}
