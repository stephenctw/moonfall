import { useEffect, useState } from "react";
import { draw, deal, victoryCheck } from "./crypto";
import { type Game } from "./model";
import { app } from "../../infrastructure/deployment/deployment";
import { sessionFor } from "../../infrastructure/sessions/signers";

// A room can be reopened while its InputBox transaction is still being
// processed. Persist the attempt so a poll or remount cannot resubmit it.
export function RoleSetup({
  g,
  who,
  busy,
  action,
  play,
}: {
  g: Game;
  who: string;
  busy: boolean;
  action: "draw" | "deal" | "confirm" | "check";
  play: (action: string, value?: unknown) => Promise<boolean>;
}) {
  const key = ["moonfall-setup", app, g.id, g.keys[who], g.turn, action].join(
    "/",
  );
  const [state, change] = useState<
    "ready" | "requesting" | "pending" | "retry"
  >("ready");
  async function submit() {
    change("requesting");
    localStorage.setItem(key, "requested");
    const ok = await play(
      action,
      action === "draw"
        ? draw(g, who)
        : action === "deal"
          ? deal(g)
          : action === "check"
            ? victoryCheck(g)
            : undefined,
    );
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
  const label =
    action === "draw"
      ? "draw opening"
      : action === "deal"
        ? "role assignment"
        : action === "check"
          ? "victory check"
          : "role confirmation";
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
