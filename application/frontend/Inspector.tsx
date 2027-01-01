import { app } from "../../infrastructure/deployment/deployment";
import { Pipeline } from "./Pipeline";
import { useState } from "react";
import { Game } from "./model";
import { Snapshot } from "./bots";
type Props = {
  g: Game;
  snapshot?: Snapshot;
  chain?: string;
};
function redact(key: string, value: unknown) {
  if (["evidence", "replay"].includes(key)) return "[withheld]";
  if (
    value &&
    typeof value === "object" &&
    "action" in value &&
    "value" in value &&
    (value.action === "audit" || value.action === "reveal")
  )
    return { ...value, value: "[one-game key withheld]" };
  return value;
}
export function Inspector({ g, snapshot, chain }: Props) {
  const [open, expand] = useState(false);
  const [tab, select] = useState("Inputs");
  const { history, ...state } = g;
  const sections: Record<string, unknown> = {
    Inputs: snapshot?.inputs ?? history,
    State: state,
    Outputs: snapshot?.outputs ?? g.result,
    Disputes: {
      verification: g.result.status,
      violations: g.result.violations,
      challengers: g.challenges,
      consensus: chain || "Pending",
    },
  };
  return (
    <details
      className="inspector"
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>Developer console</summary>
      {app && open && <Pipeline g={g} chain={chain} />}
      <p>
        {snapshot
          ? "Anvil transactions and Cartesi notices in InputBox order."
          : "Gameplay history and current room state. Outputs show the game result."}{" "}
        One-game keys are hidden.
      </p>
      <div className="bar">
        {Object.keys(sections).map((k) => (
          <button
            key={k}
            className={tab === k ? "" : "quiet"}
            aria-pressed={tab === k}
            onClick={() => select(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <pre tabIndex={0}>{JSON.stringify(sections[tab], redact, 2)}</pre>
      <div className="bar">
        {["game", "registry", "replay", "rewards"].map((file) => (
          <a
            key={file}
            target="_blank"
            rel="noreferrer"
            href={
              "https://github.com/stephenctw/moonfall/blob/main/application/backend/" +
              file +
              ".py"
            }
          >
            {file}.py ↗
          </a>
        ))}
      </div>
    </details>
  );
}
export function Activity({ g, chain }: Props) {
  const [open, set] = useState(false);
  return (
    <>
      {open ? (
        <Pipeline g={g} chain={chain} />
      ) : (
        <button className="quiet" onClick={() => set(true)}>
          Trace an InputBox receipt
        </button>
      )}
      <a href="#match-history">Explore replay</a>
    </>
  );
}
