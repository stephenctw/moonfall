import { translate } from "./messages";
import { useChinese, rolesZh } from "./Language";
import { ReplayLink, sharedPosition } from "./ReplayLink";
import { labels } from "./Scene";
import {
  app,
  chain as network,
} from "../../infrastructure/deployment/deployment";
import { useState, useEffect } from "react";
import { usePlayerName } from "../../infrastructure/networking/players";
import { Game } from "./model";
import { Snapshot } from "./bots";
import { Inspector, Activity } from "./Inspector";
import { AuditWalkthrough, ExportMatch } from "./ReplayEvidence";
import { Ballots } from "./Ballots";
import { seatActions, casualties, summary, revealed } from "./timeline";
type Props = {
  g: Game;
  snapshot?: Snapshot;
  chain?: string;
};
export function Replay(props: Props) {
  const zh = useChinese();
  const name = usePlayerName();
  const { g } = props;
  const [cursor, seek] = useState<number | undefined>(() => sharedPosition(g)),
    [playing, play] = useState(false);
  useEffect(() => {
    if (sharedPosition(g))
      document
        .getElementById("match-history")
        ?.scrollIntoView({ block: "center" });
  }, [g.id]);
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
      {app && (
        <details className="activity">
          <summary>
            Blockchain activity · {g.history.length + (g.result.status ? 1 : 0)}{" "}
            match events · {g.result.status || "In play"}
          </summary>
          <p>L1 · {network.name} · L2 · Cartesi Rollups</p>
          <p>
            Latest L2 state · Turn {g.turn} · Replay{" "}
            {g.result.status || "pending"} ·{" "}
            {props.chain || "Awaiting settlement"}
          </p>
          <Activity {...props} />
        </details>
      )}
      {g.phase === "closed" && (
        <>
          <ExportMatch key={g.id} g={g} />
          <Ballots g={g} go={go} />
        </>
      )}
      {g.phase === "closed" && g.result.roles && (
        <article>
          <h2>{translate(zh, "Roles and revealed actions")}</h2>
          <AuditWalkthrough g={g} conflict={conflict} go={go} />
          <p>{name(g.moderator)} · Moderator</p>
          {Object.entries(g.result.roles).map(([p, r]) => (
            <span className="role-chip" key={p}>
              {name(p)} · {(zh ? rolesZh : labels)[r] ?? "Invalid"}
            </span>
          ))}
          {jumped?.expected && (
            <section className="journey">
              <h3>How replay caught the moderator</h3>
              <ol>
                <li>The wolf chose {name(jumped.expected)}.</li>
                <li>The moderator announced {name(jumped.actual!)}.</li>
                <li>
                  At audit the verifier opened the encrypted order and compared
                  both targets.
                </li>
                <li>
                  The moderator forfeited{" "}
                  {g.result.penalties?.[g.moderator] ?? 0} CTSI. The remaining
                  eligible seats share the pot after the host fee.
                </li>
              </ol>
              <button
                onClick={() => {
                  go(conflict + 1);
                  document.getElementById("match-history")?.scrollIntoView();
                }}
              >
                Inspect the conflicting turn
              </button>
            </section>
          )}
          <details>
            <summary>{translate(zh, "Reveal chronological actions")}</summary>
            {g.history.map((e, i) => (
              <button className="quiet" key={i} onClick={() => go(i + 1)}>
                {translate(zh, "Turn")} {e.turn} ·{" "}
                {e.action === "move"
                  ? name(e.actor) +
                    " · " +
                    (revealed(g, i, name) || "Order unavailable")
                  : summary(e, name, zh)}
              </button>
            ))}
          </details>
        </article>
      )}
      <article className="review" id="match-history">
        <div className="bar">
          <h2>{translate(zh, "Match history")}</h2>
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
          {translate(zh, "Turn")} {event.turn} · {summary(event, name, zh)}{" "}
          {revealed(g, position - 1, name)}
        </p>
        {position === conflict + 1 && jumped?.expected && (
          <strong>
            Replay evidence · The wolf chose {name(jumped.expected)}. The
            moderator announced {name(jumped.actual!)}.
          </strong>
        )}
        {g.phase === "closed" && <ReplayLink g={g} position={position} />}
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
            {zh ? "上一步" : "Previous"}
          </button>
          <button
            onClick={() => {
              if (!playing && position === end) seek(1);
              play(!playing);
            }}
          >
            {zh
              ? playing
                ? "暫停"
                : "播放重播"
              : playing
                ? "Pause"
                : "Play replay"}
          </button>
          <button
            className="quiet"
            disabled={position === end}
            onClick={() => go(position + 1)}
          >
            {zh ? "下一步" : "Next"}
          </button>
          {conflict >= 0 && (
            <button onClick={() => go(conflict + 1)}>
              {translate(zh, "Jump to discrepancy")}
            </button>
          )}
        </div>
        <details>
          <summary>{translate(zh, "Event log")}</summary>
          {events.map((e, i) => (
            <button key={i} className="quiet" onClick={() => go(i + 1)}>
              {translate(zh, "Turn")} {e.turn} · {summary(e, name, zh)}
            </button>
          ))}
        </details>
      </article>
      <Inspector {...props} />
    </>
  );
}
