import { useEffect, useState } from "react";
import { name } from "../../infrastructure/networking/players";
import {
  decision,
  humanSeats,
  practice,
  standalone,
  type Mode,
  type Snapshot,
} from "./bots";
import { role } from "./crypto";
import { Guide, Icon, Village } from "./Village";
import { Replay } from "./Review";
import type { Game } from "./model";

type Launch = (mode: Mode) => void;
const titles: Record<Mode, string> = {
  solo: "Play solo",
  duo: "Pass and play",
  watch: "Watch a match",
  cheat: "Announce the wolf",
  wrongVillager: "Announce the wrong villager",
};
const prompts: Record<Mode, string> = {
  solo: "You and five bots",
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
  reveal: "Revealing the fallen",
  audit: "Verifying the match",
  closed: "Final report",
};
const labels: Record<string, string> = { W: "Werewolf", V: "Villager" };
export function DemoMenu({ launch }: { launch: Launch }) {
  const choice = (mode: Mode) => (
    <button key={mode} onClick={() => launch(mode)}>
      {titles[mode]}
      <span>{prompts[mode]}</span>
    </button>
  );
  return (
    <section className="demo-menu">
      <small>Free practice · No wallet or fees</small>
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
        Simulated CTSI only. The match clears when you leave.{" "}
        {standalone &&
          "The first game downloads the Python engine to this browser."}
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
  const fault = g.result.violations?.[0];
  return (
    <>
      <h2>
        {fault
          ? "Moderator caught"
          : g.result.winner === "village"
            ? "Villagers win"
            : g.result.winner === "wolf"
              ? "Wolf wins"
              : "Match interrupted"}
      </h2>
      {fault?.expected && (
        <p>
          <strong>{fault.reason}</strong> · The wolf targeted{" "}
          {name(fault.expected)}. {name(fault.actor)} announced{" "}
          {name(fault.actual!)} ({labels[g.result.roles?.[fault.actual!] ?? ""]}
          ) instead. Replay invalidated the win and slashed the moderator’s full
          stake.
        </p>
      )}
      <small>Simulated CTSI · {g.stake} per seat</small>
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
        validators happens separately on a live rollup.
      </p>
    </>
  );
}

function Match({
  mode,
  restart,
  leave,
}: {
  mode: Mode;
  restart: () => void;
  leave: () => void;
}) {
  const [session] = useState(() => practice(mode));
  const [snapshot, show] = useState<Snapshot>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [secret, unlock] = useState("");
  const [target, pick] = useState("");
  const g = snapshot?.game;
  const who = g && decision(g, mode);
  const closed = g?.phase === "closed";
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
    if (!snapshot || closed || who || error) return;
    const timer = setTimeout(
      () =>
        session
          .next(snapshot)
          .then(show)
          .catch((e) => fail(String(e))),
      mode === "cheat" || mode === "wrongVillager" ? 850 : 550,
    );
    return () => clearTimeout(timer);
  }, [session, snapshot, closed, who, error, mode]);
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
        : secret === "W"
          ? g.alive.filter((p) => p !== who)
          : []
      : [];
  const humans = g ? humanSeats(g, mode) : [];
  return (
    <main className="demo">
      <header>
        <button className="back" onClick={leave}>
          ← Back to lobby
        </button>
        <small>Free practice · Simulated CTSI</small>
      </header>
      {error ? (
        <article>
          <p role="alert">{error}</p>
          <button onClick={restart}>Retry</button>
        </article>
      ) : !g ? (
        <article role="status">
          Preparing six seats and loading the Python game engine…
        </article>
      ) : (
        <>
          <div className="layout">
            <Village
              g={g}
              who={who ?? (mode === "solo" ? humans[0] : "")}
              options={options}
              target={target}
              pick={pick}
              labels={labels}
            />
            <article id="turn-controls" key={g.phase}>
              <small>
                {g.round ? "Round " + g.round + " · " : ""}
                {phases[g.phase]}
              </small>
              {closed ? (
                <>
                  <Report g={g} busy={busy} challenge={() => submit()} />
                  <button className="quiet" onClick={restart}>
                    Rematch
                  </button>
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
                        Pass the device to {name(who)} before opening the role.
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
                      <p>
                        {g.phase === "vote"
                          ? "Who is the wolf? Your vote is public."
                          : secret === "W"
                            ? "Choose a living player to hunt."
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
                          : secret === "W"
                            ? "Hunt"
                            : "Sleep"}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <h2 aria-live="polite">
                    {g.phase === "reveal"
                      ? name(g.victim) + " was eliminated"
                      : phases[g.phase]}
                  </h2>
                  {mode === "wrongVillager" ? (
                    <p>
                      The moderator substitutes another villager on the first
                      night. The game continues until replay checks the original
                      order.
                    </p>
                  ) : mode === "cheat" ? (
                    <p>
                      The moderator names the wolf as the first victim. Replay
                      checks the apparent village win.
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
          </div>
          <Replay g={g} snapshot={snapshot} />
        </>
      )}
    </main>
  );
}

export function DemoRoot({
  lobby: Lobby,
}: {
  lobby?: React.ComponentType<{ launch: Launch }>;
}) {
  const [mode, launch] = useState<Mode>();
  const [round, change] = useState(0);
  if (mode)
    return (
      <Match
        key={round}
        mode={mode}
        restart={() => change(round + 1)}
        leave={() => launch(undefined)}
      />
    );
  if (Lobby) return <Lobby launch={launch} />;
  return (
    <main>
      <header>
        <strong>
          <Icon id="moon" /> Moonfall
        </strong>
        <Guide demo />
      </header>
      <section className="hero">
        <small>Werewolf · Six seats</small>
        <h1>Find the wolf.</h1>
        <p>Four villagers. One wolf. One moderator.</p>
      </section>
      <DemoMenu launch={launch} />
    </main>
  );
}
