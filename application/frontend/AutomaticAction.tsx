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
  play: (action: string, value?: unknown) => Promise<boolean>;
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
  const label = labels[action];
  if (state === "retry" && app && inFlight(who, action + " · " + g.id, g.turn))
    return (
      <p role="status">
        Waiting for the existing {label} transaction. Check Wallet activity.
      </p>
    );
  if (state === "retry")
    return (
      <>
        <p>Check for an existing {label} transaction before retrying.</p>
        <button onClick={submit}>Retry {label}</button>
      </>
    );
  return (
    <p role="status">
      {state === "pending"
        ? "Waiting for game state…"
        : app && !sessionFor(g, who)
          ? "Approve " + label + " in MetaMask."
          : "Submitting " + label + "…"}
    </p>
  );
}
