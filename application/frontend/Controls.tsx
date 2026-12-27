import { resolvePack } from "./pack";
import { lastWords } from "../../infrastructure/networking/speech.mjs";
import { PackTurn } from "./PackTurn";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { usePlayerName } from "../../infrastructure/networking/players";
import { Enrollment } from "../../infrastructure/sessions/Enrollment";
import { RoleSetup } from "./RoleSetup";
import { NOOP, validRole, seats, move, reveal } from "./crypto";
import { actions } from "./Scene";
import type { Game } from "./model";

export function Controls({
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
}: {
  g: Game;
  who: string;
  play: (
    a: string,
    v?: unknown,
    optIn?: boolean,
    password?: string,
  ) => Promise<boolean>;
  busy: boolean;
  blocked: boolean;
  now: number;
  secret: string;
  chain: string;
  target: string;
  pick: (player: string) => void;
  options: string[];
}) {
  const name = usePlayerName();
  const remaining = g.deadline - now;
  const closed = g.phase === "closed",
    mod = who === g.moderator,
    member = !!g.keys[who],
    alive = g.alive.includes(who);
  const order = (action: string, submit: (p: string) => void) => (
    <>
      <p>Select a seat or use the list, then confirm.</p>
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
      draw: "all seats",
      deal: "moderator",
      confirm: "players",
      night: "living players",
      resolve: "moderator",
      vote: "living players",
      check: "moderator",
      audit: "moderator",
    } as Record<string, string>
  )[g.phase];

  if (closed)
    return (
      <>
        <h2>{g.result.winner ? g.result.winner + " wins" : g.result.status}</h2>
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
            <div>
              <p>
                Rechecks the recorded result once. This does not reverse payouts
                or open a Dave tournament.
              </p>
              <button onClick={() => play("challenge")}>
                Challenge · replay again
              </button>
            </div>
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
        stake={g.stake}
        disabled={busy || blocked}
        submit={(enabled, password) =>
          play("join", undefined, enabled, password)
        }
      >
        Register seat {g.stake ? "· " + g.stake + " " + unit : ""}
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
    if (!validRole(g, secret))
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
    if (g.capacity === 9)
      return (
        <PackTurn
          key={g.turn + who}
          g={g}
          who={who}
          busy={busy}
          submit={(value) => void play("move", move(g, who, value))}
        />
      );
    if (secret === "V")
      return (
        <button onClick={() => play("move", move(g, who, NOOP))}>Noop</button>
      );
    if (validRole(g, secret))
      return order(actions[secret], (p) =>
        play("move", move(g, who, String(seats(g).indexOf(p)))),
      );
  }
  if (g.phase === "resolve" && mod && g.capacity === 9)
    return (
      <button onClick={() => play("kill", resolvePack(g))}>
        Resolve private orders
      </button>
    );
  if (g.phase === "resolve" && mod)
    return (
      <>
        <p>Wolf’s order is preselected. Changes are checked during replay.</p>
        {order("Announce victim", (p) => play("kill", p))}
      </>
    );
  if (g.phase === "vote" && now < g.vote_opens)
    return <p>Discuss suspects · Voting opens in {g.vote_opens - now}s</p>;
  if (g.phase === "vote" && g.pending.includes(who))
    return order("Cast public vote", (p) => play("vote", p));
  if (
    g.phase === "check" &&
    lastWords(g).length &&
    g.history.at(-1)!.time + 15 > now
  )
    return (
      <p>
        Last words · {lastWords(g).map(name).join(", ")} ·{" "}
        {g.history.at(-1)!.time + 15 - now}s
      </p>
    );
  if (g.phase === "check" && mod)
    return (
      <RoleSetup
        key={g.turn}
        g={g}
        who={who}
        busy={busy}
        play={play}
        action="check"
      />
    );
  if (g.phase === "audit" && mod)
    return (
      <>
        <p>
          Publish the moderator’s one-game key for final verification. All roles
          and night orders will become public.
        </p>
        <button
          onClick={() =>
            play(
              "audit",
              Promise.resolve().then(() => reveal(g, who)),
            )
          }
        >
          Run verification
        </button>
      </>
    );
  return <p>Next · {expected}</p>;
}
