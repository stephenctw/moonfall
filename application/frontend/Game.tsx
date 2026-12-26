import { Village, Icon } from "./Village";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { Backup } from "./Backup";
import { Deadline } from "./Deadline";
import { Controls } from "./Controls";
import { Chat } from "../../infrastructure/networking/Chat";
import { useEffect, useState } from "react";
import { type Game } from "./model";
import { sessionFor } from "../../infrastructure/sessions/signers";
import { name } from "../../infrastructure/networking/players";
import { consensus } from "../../infrastructure/cartesi/network";
import { role, victim } from "./crypto";

const labels: Record<string, string> = {
  W: "Werewolf",
  V: "Villager",
  "?": "Invalid role",
};
const titles: Record<string, string> = {
  lobby: "Register your seat",
  draw: "Draw the moderator",
  deal: "Deal the roles",
  confirm: "Check your role",
  night: "Night falls",
  resolve: "Choose the victim",
  vote: "Village vote",
  reveal: "Reveal the fallen",
  audit: "Verify the match",
  closed: "Match archive",
};
export function Table({
  reserve,
  blocked,
  now,
  g,
  who,
  play,
  busy,
}: {
  reserve: number;
  blocked: boolean;
  now: number;
  g: Game;
  who: string;
  play: (a: string, v?: unknown, optIn?: boolean) => Promise<boolean>;
  busy: boolean;
}) {
  const [secret, set] = useState(""),
    [choice, choose] = useState({ turn: g.turn, player: "" }),
    [chain, status] = useState("");
  const target = choice.turn === g.turn ? choice.player : "";
  const pick = (player: string) => choose({ turn: g.turn, player });
  const [keyVersion, reload] = useState(0);
  const cost = app ? Math.max(reserve, g.fee) : g.fee;
  const remaining = g.deadline - now;
  const inGrace = now >= g.due && remaining > 0;
  const mod = !!who && g.moderator === who,
    alive = g.alive.includes(who),
    member = !!g.keys[who],
    closed = g.phase === "closed";
  useEffect(() => {
    let active = true;
    if (!closed && g.roles[who])
      role(g, who)
        .then((r) => {
          if (active) set(r);
        })
        .catch((e) => {
          if (active) set(String(e));
        });
    if (mod && g.phase === "resolve")
      victim(g)
        .then((p) => {
          if (active) pick(p || "");
        })
        .catch((e) => {
          if (active) set(String(e));
        });
    return () => {
      active = false;
    };
  }, [g.turn, keyVersion]);
  useEffect(() => {
    if (!closed || !app) return;
    const poll = () =>
      consensus(g)
        .then(status)
        .catch(() => status("Consensus unavailable"));
    poll();
    const timer = setInterval(poll, 5000);
    return () => clearInterval(timer);
  }, [closed]);
  const options =
    remaining <= 0
      ? []
      : g.phase === "vote" && g.pending.includes(who)
        ? g.candidates
        : g.phase === "night" && alive && !g.moves[who] && secret === "W"
          ? g.alive.filter((p) => p !== who)
          : g.phase === "resolve" && mod
            ? g.alive
            : [];
  const fees = g.stake > 0 && !closed && (
    <p>
      Missing a deadline forfeits your full deposit. Host fee ·{" "}
      {(g.stake * 4) / 100} CTSI per seat once the room fills. Estimated cost
      per seat · {cost} CTSI. Estimated net for a moderator{" "}
      {(g.stake * 12) / 100 - cost}, winning villager{" "}
      {(g.stake * 16) / 100 - cost}, winning wolf {(g.stake * 76) / 100 - cost}.
      Actual gas costs can vary.
      {cost * 3 > g.stake * 0.12 && (
        <strong> This room is below the current fee margin.</strong>
      )}
    </p>
  );
  return (
    <>
      <div className={"phase " + g.phase}>
        <small>
          <Icon id={g.phase === "vote" ? "sun" : "moon"} /> {g.id} / Round{" "}
          {g.round} / Turn {g.turn}
        </small>
        <h1>{titles[g.phase]}</h1>
      </div>
      {g.phase === "audit" && g.interruption.missing && (
        <p>
          Play stopped during {g.interruption.missing}. The moderator must
          publish the evidence for review before settlement or forfeit the bond.
        </p>
      )}
      {!g.moderator && !closed && (
        <p>
          Everyone stakes the same amount. All six seats contribute to the
          moderator draw. Open your contribution when the room fills.
        </p>
      )}
      {g.phase === "vote" && (
        <p>
          {g.candidates.length < g.alive.length &&
            "Runoff · Only tied candidates are eligible. "}
          Votes are public and final.
        </p>
      )}
      {!closed && <Deadline g={g} who={who} now={now} />}
      {!closed && (
        <div className="clock-notes">
          {!!g.pending.length && (
            <p>Waiting for {g.pending.map(name).join(", ")}</p>
          )}
          {g.capped ? (
            <p>
              Round limit applies.{" "}
              {g.at_risk[who]
                ? "Potential penalty · " + g.at_risk[who] + " " + unit
                : "No absence penalty for this seat."}
            </p>
          ) : (
            g.pending.includes(who) && (
              <p>
                {inGrace
                  ? "Act now."
                  : "The final 30 seconds are a grace period."}{" "}
                {g.at_risk[who]
                  ? "Potential penalty · " + g.at_risk[who] + " " + unit
                  : "No deposit currently at risk."}
              </p>
            )
          )}
          {app && (
            <p>
              Block time decides acceptance. Anyone can submit an expired turn.
            </p>
          )}
        </div>
      )}

      {g.phase === "lobby" && !member && blocked && (
        <aside>
          Registration paused. Check available funds, gas margin and node sync.
        </aside>
      )}
      {g.phase === "lobby" && fees}
      <div className="layout play">
        <Village
          {...{ g, who, options: busy ? [] : options, target, pick, labels }}
        />
        <div className="side">
          <article id="turn-controls" tabIndex={-1}>
            <small>
              {closed ? g.result.status : member ? "Your seat" : "Spectating"}
            </small>
            <h2>
              {mod
                ? "Moderator"
                : labels[g.result.roles?.[who] || secret] ||
                  secret ||
                  name(who)}
            </h2>
            {!closed && member && (
              <p className="objective">
                {mod
                  ? "Announce the wolf’s target and verify the match."
                  : secret === "W"
                    ? "Reach parity with the villagers to win."
                    : secret === "V"
                      ? "Find and vote out the wolf."
                      : ""}
              </p>
            )}
            <fieldset disabled={busy}>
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
            </fieldset>
          </article>
          {member && !closed && <Chat room={g.id} who={who} />}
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
                    ? "Auto-sign on for this game"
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
      {closed && (
        <article className="replay">
          <h2>Settlement</h2>
          <p>
            {g.result.timeout
              ? (g.result.timeout === "round"
                  ? "Round limit"
                  : "Turn timeout") +
                " during " +
                g.result.missing +
                " · " +
                (g.result.pending?.map(name).join(", ") || "No required seats")
              : g.result.status === "incomplete"
                ? "No winner. Each seat receives its stake less the 4% host fee."
                : "Returns include the original deposit where applicable."}
          </p>
          {Object.entries(g.result.waived || {}).map(([p, reason]) => (
            <p key={p}>
              Absence waived · {name(p)} · {reason}
            </p>
          ))}
          {Object.entries(g.result.payouts).map(([p, amount]) => (
            <div className="bar" key={p}>
              <span>{p === "deployer" ? "Server operator" : name(p)}</span>
              <span>
                {g.result.penalties?.[p]
                  ? "Penalty −" + g.result.penalties[p] + " · "
                  : ""}
                {amount} {unit}
              </span>
            </div>
          ))}
        </article>
      )}

      <Replay g={g} />
    </>
  );
}
function Replay({ g }: { g: Game }) {
  const [cursor, seek] = useState<number>(),
    [playing, toggle] = useState(false);
  const end = g.history.length;
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(
      () => seek((v) => (v === undefined || v >= end ? 1 : v + 1)),
      900,
    );
    return () => clearInterval(t);
  }, [playing, end]);
  return (
    <article className="replay">
      <div className="bar">
        <h2>Match history</h2>
        <button onClick={() => toggle(!playing)}>
          {playing ? "Pause" : "Play replay"}
        </button>
      </div>
      <input
        aria-label="Replay position"
        type="range"
        min={1}
        max={end}
        value={cursor ?? end}
        onChange={(e) => seek(+e.target.value)}
      />
      {g.history
        .slice(0, cursor ?? end)
        .reverse()
        .map((e, i) => (
          <p key={i}>
            Turn {e.turn} ·{" "}
            {e.actor === "0x" + "0".repeat(40)
              ? "Practice timer"
              : name(e.actor)}{" "}
            · {e.action}{" "}
            {(e.action === "kill" || e.action === "vote") &&
            typeof e.value === "string"
              ? name(e.value)
              : ""}{" "}
            {e.action === "reveal" ? labels[g.revealed[e.actor]] : ""}
          </p>
        ))}
    </article>
  );
}
