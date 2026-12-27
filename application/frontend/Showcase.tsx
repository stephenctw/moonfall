import { useEffect, useState } from "react";
import {
  cleanName,
  nameHelp,
  available,
} from "../../infrastructure/networking/names";
import {
  PlayerNames,
  usePlayerName,
} from "../../infrastructure/networking/players";
import {
  decision,
  humanSeats,
  practice,
  type Mode,
  type Snapshot,
} from "./bots";
import { Deadline } from "./Deadline";
import { consensus, inspect } from "../../infrastructure/cartesi/network";
import { rpc } from "../../infrastructure/wallet/client";
import { Avatar } from "./Social";
import { Ambience, Scene, Vision, actions, labels } from "./Scene";
import { Alerts } from "./Alerts";
import { role } from "./crypto";
import { Village } from "./Village";
import { DemoChat, useDiscussion } from "./DemoChat";
import { Replay } from "./Review";
import type { Game } from "./model";

type Launch = (
  mode: Mode,
  names: string[],
  capacity?: number,
  avatars?: string[],
) => void;
const titles: Record<Mode, string> = {
  solo: "Play solo",
  duo: "Pass and play",
  watch: "Watch a match",
  cheat: "Announce the wolf",
  wrongVillager: "Announce the wrong villager",
};
const prompts: Record<Mode, string> = {
  solo: "Play against the bots",
  duo: "Two people on one device",
  watch: "Six bots · spectator mode",
  cheat: "The village appears to win immediately",
  wrongVillager: "The wolf survives and the village votes",
};
const phases: Record<string, string> = {
  draw: "Drawing the moderator",
  deal: "Dealing encrypted roles",
  confirm: "Checking each role",
  night: "Night falls",
  resolve: "The moderator opens the orders",
  vote: "Village vote",
  check: "Checking for victory",
  audit: "Verifying the match",
  closed: "Final report",
};

export function DemoMenu({ launch }: { launch: Launch }) {
  const [avatars, decorate] = useState(["", ""]);
  const [capacity, size] = useState(6);
  const [setup, choose] = useState<"solo" | "duo">();
  const [error, warn] = useState("");
  if (setup)
    return (
      <section className="demo-menu">
        <form
          className="player-names"
          onSubmit={(event) => {
            event.preventDefault();
            const names = new FormData(event.currentTarget)
              .getAll("player")
              .map(cleanName);
            if (names.some((n) => !n)) return warn(nameHelp);
            if (!available(names[0], names.slice(1)))
              return warn("Choose two different names.");
            launch(setup, names, capacity, avatars.slice(0, names.length));
          }}
        >
          <small>{titles[setup]}</small>
          <select
            aria-label="Table size"
            value={capacity}
            onChange={(e) => size(Number(e.target.value))}
          >
            <option value="6">Classic · 6 seats · 2,500 mCTSI per seat</option>
            <option value="9">Pack · 9 seats · Free</option>
          </select>
          {(setup === "solo"
            ? ["Your name"]
            : ["Player 1 name", "Player 2 name"]
          ).map((label, i) => (
            <div key={label}>
              <Avatar
                value={avatars[i]}
                change={(v) =>
                  decorate(avatars.map((old, j) => (i === j ? v : old)))
                }
              />
              <label>
                {label}
                <input
                  required
                  name="player"
                  maxLength={20}
                  autoFocus={!i}
                  autoComplete="off"
                />
              </label>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
          <div className="bar">
            <button type="submit">Start match</button>
            <button
              type="button"
              onClick={() => {
                choose(undefined);
                warn("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      </section>
    );
  const choice = (mode: Mode) => (
    <button
      key={mode}
      onClick={() =>
        mode === "solo" || mode === "duo" ? choose(mode) : launch(mode, [])
      }
    >
      {titles[mode]}
      <span>{prompts[mode]}</span>
    </button>
  );
  return (
    <section className="demo-menu">
      <small>Play Devnet · No MetaMask needed</small>
      <div>
        {choice("solo")}
        {choice("duo")}
        {choice("watch")}
      </div>
      <small>Catch a cheating moderator</small>
      <div className="cheating-options">
        {choice("cheat")}
        {choice("wrongVillager")}
      </div>
      <p>
        Local wallets sign automatically with mock CTSI. Keep this tab open
        until settlement. Leaving discards your keys and can forfeit the stake.
      </p>
    </section>
  );
}

function Report({
  g,
  challenge,
  busy,
}: {
  g: Game;
  challenge: () => void;
  busy: boolean;
}) {
  const name = usePlayerName();
  const fault = g.result.violations?.[0];
  return (
    <>
      <h2>
        {g.result.status === "incomplete"
          ? "Match interrupted"
          : fault
            ? "Moderator caught"
            : g.result.winner === "village"
              ? "Villagers win"
              : g.result.winner === "wolf"
                ? g.capacity === 9
                  ? "Wolves win"
                  : "Wolf wins"
                : "Match interrupted"}
      </h2>
      {g.result.missing && (
        <p>
          Time expired during {g.result.missing}. Missing seats ·{" "}
          {g.result.pending?.map(name).join(", ")}
        </p>
      )}
      {fault?.expected && (
        <p>
          <strong>{fault.reason}</strong> · The wolf targeted{" "}
          {name(fault.expected)}. {name(fault.actor)} announced{" "}
          {name(fault.actual!)} ({labels[g.result.roles?.[fault.actual!] ?? ""]}
          ) instead. Replay invalidated the win and slashed the moderator’s full
          stake.
        </p>
      )}
      <small>mCTSI · {g.stake} per seat</small>
      <table>
        <thead>
          <tr>
            <th>Seat</th>
            <th>Return</th>
            <th>Net</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(g.result.payouts).map(([p, n]) => (
            <tr key={p}>
              <td>
                {p === "deployer"
                  ? "Host"
                  : name(p) + (p === g.moderator ? " · Mod" : "")}
              </td>
              <td>{n}</td>
              <td>{n - (p === "deployer" ? 0 : g.stake)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {g.challenges.length ? (
        <p role="status">
          Challenge verified · Replay confirmed the same result and payouts.
        </p>
      ) : (
        <button disabled={busy} onClick={challenge}>
          Challenge result
        </button>
      )}
      <p>
        A player challenge reruns the game verifier. A PRT dispute between
        validators runs separately.
      </p>
    </>
  );
}

function Match({
  mode,
  chosen,
  capacity,
  avatars,
  restart,
  leave,
}: {
  mode: Mode;
  chosen: string[];
  capacity: number;
  avatars: string[];
  restart: () => void;
  leave: () => void;
}) {
  const [progress, update] = useState("");
  const [session] = useState(() => practice(mode, chosen, update, capacity));
  const [snapshot, show] = useState<Snapshot>();
  const [now, tick] = useState(0);
  const [chain, status] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [secret, unlock] = useState("");
  const [target, pick] = useState("");
  const chat = useDiscussion(snapshot);
  const g = snapshot?.game;
  const name = (p: string) => snapshot?.names[p] ?? p;
  const expired = !!g && now >= g.deadline;
  const discussing = g?.phase === "vote" && now < g.vote_opens;
  const who = g && !expired && !discussing ? decision(g, mode) : undefined;
  const closed = g?.phase === "closed";
  useEffect(() => {
    if (!g || !snapshot || error) return;
    let active = true;
    async function poll(game: Game, current: Snapshot) {
      try {
        if (closed) {
          const message = await consensus(game);
          if (active) status(message);
        } else {
          const time = Number((await rpc.getBlock()).timestamp);
          if (!active) return;
          tick(time);
          if (time >= game.deadline && !busy && !progress) {
            const updated = await inspect(game.id, game);
            if (
              active &&
              (updated.turn !== game.turn || updated.phase !== game.phase)
            )
              show({ ...current, game: updated });
          }
        }
      } catch {
        if (active && closed) status("Consensus unavailable");
      }
    }
    const check = () => void poll(g, snapshot);
    check();
    const timer = setInterval(check, closed ? 10000 : 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [g, snapshot, closed, error, busy, progress]);
  useEffect(() => {
    let active = true;
    session
      .start()
      .then((s) => {
        if (active) show(s);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
      session.dispose();
    };
  }, [session]);
  useEffect(() => {
    if (
      discussing ||
      !snapshot ||
      closed ||
      expired ||
      who ||
      error ||
      chat.talking ||
      busy
    )
      return;
    const timer = setTimeout(
      () =>
        session
          .next(snapshot)
          .then(show)
          .catch((e) => fail(String(e))),
      mode === "cheat" || mode === "wrongVillager" ? 850 : 550,
    );
    return () => clearTimeout(timer);
  }, [
    session,
    snapshot,
    closed,
    expired,
    who,
    error,
    mode,
    discussing,
    chat.talking,
    busy,
  ]);
  useEffect(() => {
    if (mode !== "solo" || !g || !who || secret) return;
    let active = true;
    role(g, who)
      .then((value) => {
        if (active) unlock(value);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [mode, g, who, secret]);

  async function submit(value?: string) {
    if (!snapshot || busy) return;
    wait(true);
    if (mode === "duo") unlock("");
    pick("");
    try {
      show(await session.next(snapshot, value));
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  const options =
    g && who && secret
      ? g.phase === "vote"
        ? g.candidates
        : actions[secret]
          ? g.alive.filter((p) => p !== who)
          : []
      : [];
  const humans = g ? humanSeats(g, mode) : [];
  return (
    <PlayerNames.Provider value={snapshot?.names ?? {}}>
      <main className="demo">
        <header>
          <button className="back" onClick={leave}>
            ← Back to lobby
          </button>
          <Ambience />
          <small>Anvil · Local mCTSI</small>
        </header>
        {error ? (
          <article>
            <p role="alert">{error}</p>
            <button onClick={restart}>Retry</button>
          </article>
        ) : !g ? (
          <article role="status">
            {progress || "Checking local Anvil wallets…"}
          </article>
        ) : (
          <>
            <small role="status">
              {progress ||
                g.id +
                  " · " +
                  snapshot!.inputs.length +
                  " InputBox transactions"}
            </small>
            {closed ? (
              <p>{chain || "Checking Dave finality…"}</p>
            ) : (
              now > 0 && <Deadline g={g} who={who ?? ""} now={now} />
            )}
            <Scene g={g} />
            {humans.length > 0 && (
              <Alerts room={who ? g : undefined} now={now} />
            )}
            <div className="layout">
              <Village
                g={g}
                who={who ?? (mode === "solo" ? humans[0] : "")}
                options={options}
                target={target}
                pick={pick}
                avatars={Object.fromEntries(
                  humans.map((p, i) => [p, avatars[i]]),
                )}
                labels={labels}
              />
              <div className="demo-board">
                <article id="turn-controls" key={g.phase}>
                  <small>
                    {g.round ? "Round " + g.round + " · " : ""}
                    {phases[g.phase]}
                  </small>
                  {chat.talking && !who && (
                    <p>Hear the village out before the votes come in.</p>
                  )}
                  {closed ? (
                    <>
                      <Report g={g} busy={busy} challenge={() => submit()} />
                      <button
                        disabled={busy}
                        className="quiet"
                        onClick={restart}
                      >
                        Rematch
                      </button>
                    </>
                  ) : expired ? (
                    <p>Waiting for the timeout keeper…</p>
                  ) : discussing ? (
                    <>
                      <h2>Discuss suspects · Vote in {g.vote_opens - now}s</h2>
                      {mode === "solo" &&
                        secret === "S" &&
                        g.alive.includes(humans[0]) && (
                          <Vision g={g} who={humans[0]} />
                        )}
                    </>
                  ) : who ? (
                    <>
                      <h2>
                        {mode === "duo"
                          ? "Player " + (humans.indexOf(who) + 1) + " · "
                          : ""}
                        {name(who)}’s turn
                      </h2>
                      {busy ? (
                        <p>Submitting move…</p>
                      ) : !secret && mode === "solo" ? (
                        <p>Reading your role…</p>
                      ) : !secret ? (
                        <>
                          <p>
                            Pass the device to {name(who)} before opening the
                            role.
                          </p>
                          <button
                            disabled={busy}
                            onClick={() =>
                              role(g, who)
                                .then(unlock)
                                .catch((e) => fail(String(e)))
                            }
                          >
                            Show my role
                          </button>
                        </>
                      ) : (
                        <>
                          <strong>{labels[secret]}</strong>
                          {secret === "S" && <Vision g={g} who={who} />}
                          <p>
                            {g.phase === "vote"
                              ? g.capacity === 9
                                ? "Which player is a wolf? Your vote is public."
                                : "Who is the wolf? Your vote is public."
                              : actions[secret]
                                ? actions[secret] +
                                  " · Choose another living player."
                                : "Sleep to submit your encrypted night order."}
                          </p>
                          {options.length > 0 && (
                            <select
                              aria-label="Target"
                              value={target}
                              onChange={(e) => pick(e.target.value)}
                            >
                              <option value="">Choose a player</option>
                              {options.map((p) => (
                                <option key={p} value={p}>
                                  {name(p)}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            disabled={busy || (!!options.length && !target)}
                            onClick={() => submit(target)}
                          >
                            {g.phase === "vote"
                              ? "Cast public vote"
                              : (actions[secret] ?? "Sleep")}
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <h2 aria-live="polite">
                        {g.phase === "check"
                          ? g.victim
                            ? name(g.victim) + " was eliminated"
                            : "Everyone survived"
                          : phases[g.phase]}
                      </h2>
                      {mode === "wrongVillager" ? (
                        <p>
                          The moderator substitutes another villager on the
                          first night. The game continues until replay checks
                          the original order.
                        </p>
                      ) : mode === "cheat" ? (
                        <p>
                          The moderator names the wolf as the first victim.
                          Replay checks the apparent village win.
                        </p>
                      ) : (
                        <p>
                          {humans.length && g.moderator
                            ? "Human seats · " + humans.map(name).join(", ")
                            : titles[mode]}{" "}
                          · Computer players are taking their turns.
                        </p>
                      )}
                    </>
                  )}
                </article>
                <DemoChat
                  chat={chat}
                  moderator={g.moderator}
                  who={
                    discussing
                      ? humans.find((p) => g.alive.includes(p))
                      : g.phase === "vote" && secret && !busy
                        ? who
                        : undefined
                  }
                />
              </div>
            </div>
            <Replay g={g} snapshot={snapshot} chain={chain} />
          </>
        )}
      </main>
    </PlayerNames.Provider>
  );
}

export default function Devnet({
  lobby: Lobby,
}: {
  lobby: React.ComponentType<{ menu?: React.ReactNode }>;
}) {
  const [match, setMatch] = useState<{
    mode: Mode;
    names: string[];
    avatars: string[];
    capacity: number;
  }>();
  const [round, change] = useState(0);
  if (match)
    return (
      <Match
        key={round}
        mode={match.mode}
        avatars={match.avatars}
        chosen={match.names}
        capacity={match.capacity}
        restart={() => change(round + 1)}
        leave={() => setMatch(undefined)}
      />
    );
  return (
    <Lobby
      menu={
        <DemoMenu
          launch={(mode, names, capacity = 6, avatars = []) =>
            setMatch({ mode, names, capacity, avatars })
          }
        />
      }
    />
  );
}
