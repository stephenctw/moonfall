import { translate } from "./messages";
import type { Action } from "./model";
import { useChinese, localMessage } from "./Language";
import { lastWords } from "../../infrastructure/networking/speech.mjs";
import { PackTurn } from "./PackTurn";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { usePlayerName } from "../../infrastructure/networking/players";
import { Enrollment } from "./wallet/Enrollment";
import { AutomaticAction } from "./AutomaticAction";
import type { Automatic } from "./automatic";
import { NOOP, validRole, seats, move } from "./crypto";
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
    a: Action,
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
  const zh = useChinese();
  const name = usePlayerName();
  const remaining = g.deadline - now;
  const closed = g.phase === "closed",
    mod = who === g.moderator,
    member = !!g.keys[who],
    alive = g.alive.includes(who);
  const order = (action: string, submit: (p: string) => void) => (
    <>
      <p>{translate(zh, "Select a seat or use the list, then confirm.")}</p>
      <select
        aria-label="Target"
        value={options.includes(target) ? target : ""}
        onChange={(e) => pick(e.target.value)}
      >
        <option value="">{translate(zh, "Choose a player")}</option>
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
        {zh && action === "Hunt" ? "襲擊" : action}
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
        <h2>
          {g.result.winner
            ? zh
              ? g.result.winner === "wolf"
                ? "狼人獲勝"
                : "好人獲勝"
              : g.result.winner + " wins"
            : localMessage(g.result.status ?? "", zh)}
        </h2>
        {g.result.violations?.map((v, i) => (
          <p key={i}>
            {localMessage(v.reason, zh)} · {name(v.actor)}{" "}
            {v.expected &&
              "expected " + name(v.expected) + " / got " + name(v.actual!)}
          </p>
        ))}
        <p>
          {localMessage(chain || "", zh) ||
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
                {translate(
                  zh,
                  "Rechecks the recorded result once. This does not reverse payouts or open a Dave tournament.",
                )}
              </p>
              <button onClick={() => play("challenge")}>
                {translate(zh, "Challenge · replay again")}
              </button>
            </div>
          )}
        <p>
          {translate(zh, "Challenges logged")} · {g.challenges.length}
        </p>
      </>
    );
  // A browser clock alone must never trigger release of the evidence key.
  // A timeout input moves the guest into audit before we publish it.
  if (remaining <= 0)
    return app ? (
      <button onClick={() => play("timeout")}>
        {translate(zh, "Submit timeout")}
      </button>
    ) : (
      <p>{translate(zh, "Closing expired room…")}</p>
    );
  if (
    g.phase === "lobby" &&
    !member &&
    g.roster?.length &&
    !g.roster.includes(who)
  )
    return <p>Registration is restricted to the reserved wallets.</p>;
  if (g.phase === "lobby" && !member)
    return (
      <Enrollment
        key={g.id + "/" + who}
        room={g.id}
        who={who}
        capacity={g.capacity}
        stake={g.stake}
        disabled={busy || blocked}
        submit={(enabled, password) =>
          play("join", undefined, enabled, password)
        }
      >
        Register seat {g.stake ? "· " + g.stake + " " + unit : ""}
      </Enrollment>
    );
  const automatic = (action: Automatic) => (
    <AutomaticAction
      key={g.id + who + g.turn + action}
      {...{ g, who, busy, play, action }}
    />
  );
  if (g.phase === "draw" && g.pending.includes(who)) return automatic("draw");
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
  if (mod && member) {
    if (g.phase === "deal" || g.phase === "check" || g.phase === "audit")
      return automatic(g.phase);
    if (g.phase === "resolve") return automatic("kill");
    return <p>Waiting for {expected}.</p>;
  }
  if (g.phase === "confirm" && g.pending.includes(who)) {
    if (!secret) return <p>{translate(zh, "Checking your encrypted role…")}</p>;
    if (!validRole(g, secret))
      return (
        <p>
          {translate(zh, "Role could not be verified. Confirmation withheld.")}
        </p>
      );
    return automatic("confirm");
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
  if (g.phase === "vote" && now < g.vote_opens)
    return <p>Discuss suspects · Voting opens in {g.vote_opens - now}s</p>;
  if (g.phase === "vote" && g.pending.includes(who))
    return order(translate(zh, "Cast public vote"), (p) => play("vote", p));
  return <p>Next · {expected}</p>;
}
