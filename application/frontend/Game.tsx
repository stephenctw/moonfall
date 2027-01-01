import { translate } from "./messages";
import { usePolling } from "./usePolling";
import type { Action } from "./model";
import { useChinese, rolesZh } from "./Language";
import { discussionEnds } from "../../infrastructure/networking/speech.mjs";
import { StakePreview } from "./StakePreview";
import { Replay } from "./Review";
import { Village } from "./Village";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { Backup } from "./Backup";
import { Controls } from "./Controls";
import { Chat } from "./game/Chat";
import { useEffect, useState } from "react";
import { type Game } from "./model";
import { sessionFor } from "../../infrastructure/sessions/signers";
import { usePlayerName } from "../../infrastructure/networking/players";
import { consensus } from "../../infrastructure/cartesi/network";
import { Scene, labels, Vision } from "./Scene";
import { preview } from "../economy";
import { hasSeat, role } from "./crypto";
import { turnTargets } from "./targets";
import { TableStatus } from "./TableStatus";
import { Settlement } from "./Settlement";
export function Table({
  rate,
  reserve,
  avatars,
  watch,

  blocked,
  now,
  g,
  who,
  play,
  busy,
}: {
  rate: number;
  reserve: number;
  avatars?: Record<string, string>;
  watch: boolean;

  blocked: boolean;
  now: number;
  g: Game;
  who: string;
  play: (
    a: Action,
    v?: unknown,
    optIn?: boolean,
    password?: string,
  ) => Promise<boolean>;
  busy: boolean;
}) {
  const zh = useChinese();
  const name = usePlayerName();
  const [secret, set] = useState(""),
    [choice, choose] = useState({ turn: g.turn, player: "" }),
    [chain, status] = useState("");
  const target = choice.turn === g.turn ? choice.player : "";
  const pick = (player: string) => choose({ turn: g.turn, player });
  const [keyVersion, reload] = useState(0);
  const cost = app ? Math.max(reserve, g.fee) : g.fee;
  const mod = !!who && g.moderator === who,
    member = !!g.keys[who],
    closed = g.phase === "closed";
  useEffect(() => {
    let active = true;
    set("");
    if (!closed && g.roles[who])
      role(g, who)
        .then((r) => {
          if (active) set(r);
        })
        .catch((e) => {
          if (active) set(String(e));
        });
    return () => {
      active = false;
    };
  }, [g.turn, keyVersion]);
  usePolling(
    closed && app ? g.id : null,
    5000,
    () => consensus(g),
    status,
    () => status("Consensus unavailable"),
  );
  useEffect(() => {
    if (!mod || closed || !app) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [mod, closed]);
  const missing = member && !closed && !hasSeat(g, who);
  const options = missing ? [] : turnTargets(g, who, secret, now);
  const fees = g.stake > 0 && !closed && (
    <StakePreview capacity={g.capacity} stake={g.stake} cost={cost} />
  );
  return (
    <>
      <Scene g={g} />
      <TableStatus {...{ g, who, watch, now, blocked }} />
      {g.phase === "lobby" && fees}
      <div className="layout play">
        <Village
          {...{
            g,
            who,
            options: busy ? [] : options,
            target,
            pick,
            labels,
            avatars,
          }}
        />
        <div className="side">
          <article id="turn-controls" tabIndex={-1}>
            <small>
              {closed
                ? g.result.status
                : member
                  ? translate(zh, "Your seat")
                  : translate(zh, "Spectating")}
            </small>
            <h2>
              {mod
                ? translate(zh, "Moderator")
                : (zh ? rolesZh : labels)[g.result.roles?.[who] || secret] ||
                  secret ||
                  (who ? name(who) : "Public table")}
            </h2>
            {!closed && member && (
              <p className="objective">
                {mod
                  ? translate(
                      zh,
                      "Keep this room open. Your browser handles the deal, night orders, victory checks and final audit.",
                    )
                  : secret === "W"
                    ? g.capacity === 9
                      ? translate(
                          zh,
                          "Eliminate all ordinary villagers or all special roles.",
                        )
                      : translate(zh, "Reach parity with the villagers to win.")
                    : secret === "V"
                      ? translate(zh, "Find and vote out every wolf.")
                      : ""}
              </p>
            )}
            {mod && !closed && member && (
              <section aria-label="Moderator dashboard">
                <strong>
                  {missing
                    ? "Automation paused"
                    : !app
                      ? "Automatic moderation"
                      : sessionFor(g, who)
                        ? translate(zh, "Auto-sign on for this game")
                        : translate(zh, "Approve each action in MetaMask")}
                </strong>
                <p>
                  {g.alive.length} players alive ·{" "}
                  {
                    g.history.filter(
                      (e) =>
                        e.actor === who &&
                        ["deal", "kill", "check"].includes(e.action),
                    ).length
                  }{" "}
                  moderator actions accepted
                </p>
                {g.stake > 0 && (
                  <p>
                    Verified return ·{" "}
                    {g.stake + preview(g.capacity, g.stake, 0).moderator} {unit}{" "}
                    before gas
                  </p>
                )}
                <p>
                  {translate(
                    zh,
                    "The final audit publishes the one-game evidence key and reveals all roles.",
                  )}
                </p>
              </section>
            )}
            {secret === "S" && <Vision g={g} who={who} />}
            {missing ? (
              <aside role="alert">
                {zh
                  ? "找不到座位金鑰。請用相同錢包還原備份。倒數仍在繼續。"
                  : (mod ? "Moderator seat key missing. " : "") +
                    "Restore your encrypted backup below with the same wallet. The clock keeps running."}
                <button
                  type="button"
                  onClick={() => {
                    const panel =
                      document.querySelector<HTMLDetailsElement>(
                        "#seat-backup",
                      );
                    if (panel) {
                      panel.open = true;
                      panel.querySelector("input")?.focus();
                    }
                  }}
                >
                  {translate(zh, "Restore this seat")}
                </button>
              </aside>
            ) : (
              <fieldset disabled={busy}>
                {watch ? (
                  <p>{translate(zh, "Watching public actions only")}</p>
                ) : (
                  <Controls
                    {...{
                      g,
                      who,
                      play,
                      busy,
                      blocked,
                      now,
                      secret,
                      chain,
                      target,
                      pick,
                      options,
                    }}
                  />
                )}
              </fieldset>
            )}
          </article>
          {member && (!closed || (now > 0 && now < discussionEnds(g))) && (
            <Chat key={g.id + who} game={g} who={who} now={now} />
          )}
          {g.phase !== "lobby" && fees && (
            <details>
              <summary>
                Stake and fees · {g.stake} {unit}
              </summary>
              {fees}
            </details>
          )}
          {app &&
            member &&
            !closed &&
            (g.sessions?.[who] ? (
              <div>
                <p>
                  {sessionFor(g, who)
                    ? translate(zh, "Auto-sign on for this game")
                    : "Manual signing · session still registered"}
                </p>
                <button disabled={busy} onClick={() => play("revoke")}>
                  Revoke auto-sign in MetaMask
                </button>
              </div>
            ) : (
              <p>Manual signing · MetaMask</p>
            ))}
          {app && member && !closed && (
            <p>
              Save an encrypted seat backup now. Missing a key can cost your
              stake.
            </p>
          )}
          {member && !closed && (
            <Backup
              key={who}
              g={g}
              who={who}
              restored={() => reload((v) => v + 1)}
            />
          )}
        </div>
      </div>
      {closed && <Settlement {...{ g, who, rate }} />}
      <Replay g={g} chain={chain} />
    </>
  );
}
