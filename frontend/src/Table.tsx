import { unit } from "./deployment";
import { Backup } from "./Backup";
import { Enrollment } from "./Enrollment";
import { Deadline } from "./Deadline";
import { RoleSetup } from "./RoleSetup";
import { Chat } from "./Chat";
import { useEffect, useState } from "react";
import { app, sessionFor, consensus, name, type Game } from "./network";
import { role, seats, move, victim, reveal } from "./crypto";

const labels: Record<string, string> = {
  W: "Werewolf",
  V: "Villager",
  "?": "Invalid role",
};
const titles: Record<string, string> = {
  lobby: "Gather the village",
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
  now,
  g,
  who,
  play,
  busy,
}: {
  reserve: number;
  now: number;
  g: Game;
  who: string;
  play: (a: string, v?: unknown, optIn?: boolean) => Promise<boolean>;
  busy: boolean;
}) {
  const [secret, set] = useState(""),
    [target, pick] = useState(""),
    [chain, status] = useState("");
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
  const order = (
    options: string[],
    action: string,
    submit: (p: string) => void,
  ) => (
    <>
      <select
        aria-label="Target"
        value={options.includes(target) ? target : ""}
        onChange={(e) => pick(e.target.value)}
      >
        <option value="">Choose a player</option>
        {options.map((p) => (
          <option key={p} value={p}>
            {name(p)}
          </option>
        ))}
      </select>
      <button
        disabled={!options.includes(target)}
        onClick={() => submit(target)}
      >
        {action}
      </button>
    </>
  );
  const expected = (
    {
      lobby: "waiting for players",
      draw: "all six seats",
      deal: "moderator",
      confirm: "players",
      night: "living players",
      resolve: "moderator",
      vote: "living players",
      reveal: name(g.victim),
      audit: "moderator",
    } as Record<string, string>
  )[g.phase];
  function controls() {
    if (closed)
      return (
        <>
          <h2>
            {g.result.winner ? g.result.winner + " wins" : g.result.status}
          </h2>
          {g.result.violations?.map((v, i) => (
            <p key={i}>
              {v.reason} · {name(v.actor)}{" "}
              {v.expected &&
                "expected " + name(v.expected) + " / got " + name(v.actual!)}
            </p>
          ))}
          <p>
            {chain ||
              (!app
                ? g.result.settled
                  ? "Practice credits released"
                  : "Pending practice settlement"
                : "Checking Dave…")}
          </p>
          {!app && !g.result.settled && (
            <button onClick={() => play("settle")}>Release test credits</button>
          )}
          {member &&
            ((!mod && g.result.roles) || g.result.timeout) &&
            !g.challenges.includes(who) && (
              <button onClick={() => play("challenge")}>
                Challenge · replay again
              </button>
            )}
          <p>Challenges logged · {g.challenges.length}</p>
        </>
      );
    if (
      remaining <= 0 &&
      app &&
      mod &&
      g.phase !== "audit" &&
      Object.keys(g.roles).length &&
      now < g.deadline + 330
    )
      return (
        <button
          onClick={() =>
            play(
              "audit",
              Promise.resolve().then(() => reveal(g, who)),
            )
          }
        >
          Review expired turn · publish evidence
        </button>
      );
    if (remaining <= 0)
      return app ? (
        <button onClick={() => play("timeout")}>Submit timeout</button>
      ) : (
        <p>Closing expired room…</p>
      );
    if (g.phase === "lobby" && !member)
      return (
        <Enrollment
          disabled={busy}
          submit={(enabled) => play("join", undefined, enabled)}
        >
          Join room {g.stake ? "· " + g.stake + " " + unit : ""}
        </Enrollment>
      );
    if (g.phase === "draw" && g.pending.includes(who))
      return (
        <RoleSetup
          key={g.turn}
          g={g}
          who={who}
          busy={busy}
          play={play}
          action="draw"
        />
      );
    if (g.phase === "deal" && mod)
      return (
        <RoleSetup
          key={g.turn}
          g={g}
          who={who}
          busy={busy}
          play={play}
          action="deal"
        />
      );
    if (g.phase === "confirm" && g.pending.includes(who)) {
      if (!secret) return <p>Checking your encrypted role…</p>;
      if (secret !== "W" && secret !== "V")
        return <p>Role could not be verified. Confirmation withheld.</p>;
      return (
        <RoleSetup
          key={g.turn}
          g={g}
          who={who}
          busy={busy}
          play={play}
          action="confirm"
        />
      );
    }
    if (g.phase === "night" && alive && !g.moves[who]) {
      if (secret === "V")
        return (
          <button onClick={() => play("move", move(g, who, "-"))}>Sleep</button>
        );
      if (secret === "W")
        return order(
          g.alive.filter((p) => p !== who),
          "Hunt",
          (p) => play("move", move(g, who, String(seats(g).indexOf(p)))),
        );
    }
    if (g.phase === "resolve" && mod)
      return (
        <>
          <p>Wolf’s order is preselected. Changes are checked during replay.</p>
          {order(g.alive, "Announce victim", (p) => play("kill", p))}
        </>
      );
    if (g.phase === "vote" && g.pending.includes(who))
      return order(g.candidates, "Cast public vote", (p) => play("vote", p));
    if (
      (g.phase === "reveal" && who === g.victim) ||
      (g.phase === "audit" && mod)
    )
      return (
        <>
          <p>Publish this seat’s one-game key to verify the evidence.</p>
          <button
            onClick={() =>
              play(
                mod ? "audit" : "reveal",
                Promise.resolve().then(() => reveal(g, who)),
              )
            }
          >
            {mod ? "Run verification" : "Reveal role"}
          </button>
        </>
      );
    return <p>Next · {expected}</p>;
  }
  return (
    <>
      <small>
        {g.id} / Round {g.round} / Turn {g.turn}
      </small>
      <h1>{titles[g.phase]}</h1>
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
          Everyone can see each vote as it arrives. You cannot change your vote.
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

      {g.stake > 0 && !closed && (
        <p>
          Missing a deadline forfeits your full deposit. Host fee ·{" "}
          {(g.stake * 4) / 100} CTSI per seat once the room fills. Estimated
          cost per seat · {cost} CTSI. Estimated net for a winning villager{" "}
          {(g.stake * 16) / 100 - cost}, winning wolf{" "}
          {(g.stake * 76) / 100 - cost}. Actual gas costs can vary.
          {cost * 3 > g.stake * 0.12 && (
            <strong> This room is below the current fee margin.</strong>
          )}
        </p>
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
      {member && !closed && (
        <Backup
          key={who}
          g={g}
          who={who}
          restored={() => reload((v) => v + 1)}
        />
      )}
      <div className="layout">
        <section>
          <div className="seats">
            {Object.keys(g.keys).map((p) => {
              const role = g.result.roles?.[p] || g.revealed[p];
              const done =
                g.phase === "draw"
                  ? !g.pending.includes(p)
                  : g.phase === "night"
                    ? g.moves[p]
                    : g.phase === "vote"
                      ? g.votes[p]
                      : g.phase === "confirm"
                        ? g.confirmed.includes(p)
                        : false;
              return (
                <article key={p} className={p === who ? "me" : ""}>
                  <h3>
                    {name(p)} {done ? "✓" : ""}
                  </h3>
                  <p>
                    {!g.moderator
                      ? "Awaiting draw"
                      : p === g.moderator
                        ? "Moderator"
                        : labels[role] ||
                          (g.alive.includes(p) ? "Alive" : "Fallen")}
                  </p>
                  {g.phase === "vote" && g.votes[p] && (
                    <p>Voted for {name(g.votes[p])}</p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
        <article id="turn-controls" tabIndex={-1}>
          <small>
            {closed ? g.result.status : member ? "Your seat" : "Spectating"}
          </small>
          <h2>
            {mod
              ? "Moderator"
              : labels[g.result.roles?.[who] || secret] || secret || name(who)}
          </h2>
          <fieldset disabled={busy}>{controls()}</fieldset>
        </article>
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
                ? "Missing evidence or actions. Deposits refunded."
                : "Returns include the original deposit where applicable."}
          </p>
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
      {member && !closed && <Chat room={g.id} who={who} />}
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
