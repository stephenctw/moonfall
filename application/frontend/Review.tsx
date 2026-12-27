import { app } from "../../infrastructure/deployment/deployment";
import { Pipeline } from "./Pipeline";
import { useState, useEffect } from "react";
import { usePlayerName } from "../../infrastructure/networking/players";
import type { Game, Lobby } from "./model";
import type { Snapshot } from "./bots";

type Props = {
  withdrawal?: Lobby["withdrawals"][string][number];
  g: Game;
  snapshot?: Snapshot;
  chain?: string;
};
type Event = Game["history"][number];
const seatActions: Record<string, string> = {
  join: "Joined",
  draw: "Entered draw",
  deal: "Dealt roles",
  confirm: "Confirmed role",
  move: "Order sent",
  kill: "Resolved orders",
  vote: "Voted",
  check: "Checked victory",
  timeout: "Timeout",
};

function casualties(e: Event): string[] {
  if (e.action !== "kill") return [];
  return typeof e.value === "string"
    ? [e.value]
    : Array.isArray(e.value)
      ? e.value
      : ((e.value as { fallen?: string[] }).fallen ?? []);
}
function summary(e: Event, name: (address: string) => string) {
  const actor =
    e.actor === "0x" + "0".repeat(40) ? "Practice timer" : name(e.actor);
  const detail: Record<string, string> = {
    join: "registered",
    draw: "opened a draw commitment",
    deal: "dealt encrypted roles",
    confirm: "confirmed a role",
    move: "submitted an encrypted order",
    check:
      e.value === "finish" ? "Requested final verification" : "Play continues",
    vote: "voted for " + name(String(e.value)),
    kill:
      e.action === "kill" && typeof e.value !== "string"
        ? !Array.isArray(e.value) && !("fallen" in (e.value as object))
          ? "Delivered private reports"
          : "Casualties · " + (casualties(e).map(name).join(", ") || "None")
        : "Moderator announced " + name(String(e.value)) + " as the victim",
  };
  return actor + " · " + (detail[e.action] ?? e.action);
}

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
function Inspector({ g, snapshot, chain, withdrawal }: Props) {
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
      {app && open && <Pipeline g={g} chain={chain} withdrawal={withdrawal} />}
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
export function Replay(props: Props) {
  const name = usePlayerName();
  const { g } = props;
  const [cursor, seek] = useState<number>(),
    [playing, play] = useState(false);
  const end = g.history.length;
  const position = Math.min(cursor ?? end, end);
  const events = g.history.slice(0, position);
  const event = events.at(-1);
  useEffect(() => {
    if (!playing) return;
    if (position >= end) {
      play(false);
      return;
    }
    const t = setTimeout(() => seek(position + 1), 700);
    return () => clearTimeout(t);
  }, [playing, position, end]);
  if (!event) return null;
  const jumped = g.result.violations?.find((v) => v.reason === "Wrong victim");
  const conflict = jumped
    ? g.history.findIndex((e) => e.action === "kill" && e.turn === jumped.turn)
    : -1;
  const go = (step: number) => {
    play(false);
    seek(step);
  };
  return (
    <>
      <article className="review">
        <div className="bar">
          <h2>Match history</h2>
          <small>
            {position} / {end}
          </small>
        </div>
        {g.tiebreak?.selected &&
          g.tiebreak.turn &&
          event.turn >= g.tiebreak.turn && (
            <p>
              <strong>Tie-break draw</strong> ·{" "}
              {g.tiebreak.candidates?.map(name).join(", ")} tied. The original
              seat draw contributions selected {name(g.tiebreak.selected)} for
              elimination.
            </p>
          )}
        <div className="timeline">
          {Object.keys(g.keys).map((p) => {
            const last = events
              .slice()
              .reverse()
              .find((e) => e.actor === p);
            const fallen = events.some(
              (e) =>
                e.eliminated === p ||
                casualties(e).includes(p) ||
                (e.actor === p && e.action === "reveal"),
            );
            return (
              <div
                key={p}
                className={
                  event.actor === p
                    ? "current"
                    : position !== conflict + 1
                      ? ""
                      : p === jumped?.expected
                        ? "expected"
                        : p === jumped?.actual
                          ? "announced"
                          : ""
                }
              >
                <b>{name(p)}</b>
                <br />
                {position === conflict + 1 && p === jumped?.expected
                  ? "Hunt target"
                  : position === conflict + 1 && p === jumped?.actual
                    ? "False announcement"
                    : fallen
                      ? "Fallen"
                      : last?.action === "kill" &&
                          typeof last.value === "string"
                        ? "Announced victim"
                        : (last && seatActions[last.action]) || "Waiting"}
              </div>
            );
          })}
        </div>
        <p aria-live="polite">
          Turn {event.turn} · {summary(event, name)}
        </p>
        {position === conflict + 1 && jumped?.expected && (
          <strong>
            Replay evidence · The wolf chose {name(jumped.expected)}. The
            moderator announced {name(jumped.actual!)}.
          </strong>
        )}
        <input
          aria-label="Replay position"
          type="range"
          min={1}
          max={end}
          value={position}
          onChange={(e) => go(+e.target.value)}
        />
        <div className="bar">
          <button
            className="quiet"
            disabled={position <= 1}
            onClick={() => go(position - 1)}
          >
            Previous
          </button>
          <button
            onClick={() => {
              if (!playing && position === end) seek(1);
              play(!playing);
            }}
          >
            {playing ? "Pause" : "Play replay"}
          </button>
          <button
            className="quiet"
            disabled={position === end}
            onClick={() => go(position + 1)}
          >
            Next
          </button>
          {conflict >= 0 && (
            <button onClick={() => go(conflict + 1)}>
              Jump to discrepancy
            </button>
          )}
        </div>
        <details>
          <summary>Event log</summary>
          {events.map((e, i) => (
            <button key={i} className="quiet" onClick={() => go(i + 1)}>
              Turn {e.turn} · {summary(e, name)}
            </button>
          ))}
        </details>
      </article>
      <Inspector {...props} />
    </>
  );
}
