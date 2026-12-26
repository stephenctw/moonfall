import { Funds } from "./Funds";
import { remote } from "./deployment";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  app,
  connect,
  discardClosedSessions,
  provider,
  rpc,
  inspect,
  send,
  demos,
  name,
  type Game,
  type Lobby,
} from "./network";
import { Enrollment } from "./Enrollment";
import { Table } from "./Table";
import { duration, urgency } from "./Deadline";
import { register } from "./crypto";
import "./style.css";

function nextSeat(game: Game) {
  if (game.phase === "lobby") return demos.find((p) => !game.keys[p]);
  return game.pending[0];
}
function App() {
  const [who, choose] = useState(app ? "" : demos[0]),
    [id, open] = useState(""),
    [g, setGame] = useState<Game>(),
    [lobby, list] = useState<Lobby>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [level, tier] = useState(0),
    [gas, setGas] = useState(1),
    [rate, setRate] = useState(125000),
    [room, edit] = useState(""),
    [mine, show] = useState(false);
  // Reserve 2.4M gas for turns, runoffs and token operations. Never lower the manual cap.
  const [quote, quoteGas] = useState(0);
  useEffect(() => {
    if (!app) return;
    let live = true;
    const refresh = () =>
      rpc
        .getGasPrice()
        .then((v) => {
          if (live) quoteGas(Number(v) / 1e9);
        })
        .catch(() => {
          if (live) quoteGas(-1);
        });
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  const budget = Math.max(gas, quote * 1.5);
  const reserve = Math.ceil((2400000 * budget * rate) / 1e9);
  const fee = level ? reserve : 0;
  const minimum = Math.max(2500, Math.ceil(fee / 4) * 100);
  const stake = minimum * level;
  const unavailable =
    !!level &&
    (stake > 20000 ||
      gas <= 0 ||
      rate <= 0 ||
      (app && quote <= 0) ||
      !Number.isSafeInteger(stake));
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => setNow((previous) => previous + 1), 1000);
    return () => clearInterval(tick);
  }, []);
  const [revision, update] = useState(0);
  useEffect(() => {
    if (!app || !provider) return;
    const changed = (accounts: string[]) =>
      choose(accounts[0]?.toLowerCase() || "");
    provider.on("accountsChanged", changed);
    return () => {
      provider?.removeListener("accountsChanged", changed);
    };
  }, []);
  useEffect(() => {
    let active = true,
      timer: number;
    async function refresh() {
      try {
        const data = await inspect();
        const detail =
          id && data.games.some((r: Game) => r.id === id)
            ? await inspect(id)
            : undefined;
        if (active) {
          discardClosedSessions(data.games);
          list(data);
          setNow(data.now);
          setGame(detail);
        }
      } catch (e) {
        if (active) warn(String(e));
      }
      if (active) timer = window.setTimeout(refresh, app ? 3500 : 1000);
    }
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, revision]);
  async function run(fn: () => Promise<unknown>) {
    warn("");
    wait(true);
    try {
      await fn();
      update((v) => v + 1);
      return true;
    } catch (e) {
      warn(String(e));
      return false;
    } finally {
      wait(false);
    }
  }
  function play(action: string, value?: unknown, optIn = false) {
    return run(async () => {
      if (!who) throw Error("Connect MetaMask first");
      const game = action === "create" ? room.trim().toLowerCase() : id;
      if (!/^[a-z0-9-]{1,32}$/.test(game))
        throw Error("Use 1–32 letters, numbers or hyphens");
      const debit =
        action === "create" ? 5 * stake : action === "join" ? g?.stake || 0 : 0;
      if (debit && (!lobby || (lobby.balances[who] ?? lobby.initial) < debit))
        throw Error("Insufficient available test CTSI for this room.");
      await send(
        who,
        {
          version: 1,
          game,
          action,
          stake: action === "join" ? g!.stake : stake,
          fee: action === "join" ? g!.fee : fee,
          turn: action === "create" ? 1 : g?.turn,
          value: ["join", "create"].includes(action)
            ? await register(game, who)
            : await value,
        },
        g,
        optIn,
      );
      if (action === "create") {
        open(game);
        edit("");
      }
    });
  }
  const pending = lobby?.games
    .filter((r) => urgency(r, who, now))
    .sort((a, b) => a.deadline - b.deadline)[0];
  useEffect(() => {
    document.title = pending
      ? "Your turn · " +
        duration(pending.deadline - now) +
        " · " +
        pending.id +
        " · Moonfall"
      : "Moonfall · Werewolf";
  }, [pending, now]);
  const next = g && nextSeat(g);
  const games =
    lobby?.games.filter((r) => !mine || r.players.includes(who)) || [];
  return (
    <main>
      <header>
        <strong onClick={() => open("")}>☾ Moonfall</strong>
        <small>
          {remote
            ? "Dave · Sepolia"
            : app
              ? "Dave · Local chain"
              : "Local practice"}
        </small>
        <div className="wallet">
          {who && lobby && (
            <span>{lobby.balances[who] ?? lobby.initial} test CTSI</span>
          )}
          {app ? (
            <button onClick={() => run(async () => choose(await connect()))}>
              {who ? name(who) : "Connect MetaMask"}
            </button>
          ) : (
            <select
              disabled={busy}
              aria-label="Demo seat"
              value={who}
              onChange={(e) => {
                choose(e.target.value);
                warn("");
              }}
            >
              {demos.map((p) => (
                <option key={p} value={p}>
                  {name(p)}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>
      {app && who && lobby && !id && (
        <Funds key={who} {...{ who, lobby, busy, run }} />
      )}
      {error && (
        <aside role="alert" onClick={() => warn("")}>
          {error} ×
        </aside>
      )}
      {busy && <aside>Submitting action…</aside>}
      {id ? (
        <>
          <button
            className="back"
            onClick={() => {
              open("");
              warn("");
            }}
          >
            ← All rooms
          </button>
          {pending && pending.id !== id && (
            <button className="next" onClick={() => open(pending.id)}>
              Your turn in {pending.id} · {duration(pending.deadline - now)} →
            </button>
          )}
          {!app && next && next !== who && (
            <button
              className="next"
              disabled={busy}
              onClick={() => {
                choose(next);
                warn("");
              }}
            >
              Switch to {name(next)} →
            </button>
          )}
          {g?.id === id ? (
            <Table key={id + who} {...{ g, who, play, busy, now, reserve }} />
          ) : (
            <p>Waiting for room…</p>
          )}
        </>
      ) : (
        <>
          <section className="hero">
            <small>Werewolf / Six seats</small>
            <h1>Find the wolf.</h1>
            <p>Four villagers. One wolf. One moderator.</p>
          </section>
          <div className="layout">
            <section>
              <div className="bar">
                <h2>Game rooms</h2>
                <button className="back" onClick={() => show(!mine)}>
                  {mine ? "Show all" : "My games"}
                </button>
              </div>
              {!games.length && (
                <article>
                  <h3>No rooms yet</h3>
                  <p>Create a room to take the moderator seat.</p>
                </article>
              )}
              {games.map((r) => (
                <button
                  key={r.id}
                  className={"room " + urgency(r, who, now)}
                  onClick={() => open(r.id)}
                >
                  <div>
                    {r.id}
                    <p>
                      {r.players.length}/6 ·{" "}
                      {r.stake ? r.stake + " test CTSI" : "Free"}{" "}
                      {r.challenges ? "· Challenged" : ""}
                      {r.deadline > 0 && (
                        <>
                          {" "}
                          ·{" "}
                          {r.deadline <= now ? (
                            "Expired"
                          ) : (
                            <span className="room-time">
                              {r.pending.includes(who)
                                ? "Your turn"
                                : "Closes in"}{" "}
                              · {duration(r.deadline - now)}
                            </span>
                          )}
                        </>
                      )}
                    </p>
                  </div>
                  <small>{r.status || r.phase} →</small>
                </button>
              ))}
            </section>
            <article>
              <h2>Moderate a game</h2>
              <label>
                Room name
                <input
                  value={room}
                  placeholder="pine-hollow"
                  maxLength={32}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <label>
                Seat deposit
                <select value={level} onChange={(e) => tier(+e.target.value)}>
                  {[0, 1, 2].map((n) => (
                    <option value={n} key={n}>
                      {n ? n * minimum + " test CTSI" : "Free"}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {stake
                  ? "Moderator bond · " + stake * 5 + " test CTSI"
                  : "No deposit required"}
              </p>
              {level > 0 && (
                <>
                  <label>
                    Gas price · gwei
                    <input
                      type="number"
                      min="0.001"
                      step="0.1"
                      value={gas}
                      onChange={(e) => setGas(+e.target.value)}
                    />
                  </label>
                  <label>
                    CTSI per ETH
                    <input
                      type="number"
                      min="1"
                      value={rate}
                      onChange={(e) => setRate(+e.target.value)}
                    />
                  </label>
                  <p>
                    Reserve for 2.4M gas at {budget.toFixed(3)} gwei · {fee}{" "}
                    CTSI per seat
                  </p>
                  {unavailable ? (
                    <p>Fee budget outside test limits. Choose free play.</p>
                  ) : (
                    <p>
                      Actual costs can exceed this estimate. Missed turns can
                      cost up to the full deposit or moderator bond. Server fee
                      · {(stake * 4) / 100} CTSI per verified game. Estimated
                      net · Villager +{(stake * 21) / 100 - fee}, wolf +
                      {(stake * 84) / 100 - fee}, moderator +
                      {(stake * 12) / 100 - fee} CTSI
                    </p>
                  )}
                </>
              )}
              <Enrollment
                key={JSON.stringify([who, room])}
                disabled={!room || busy || unavailable}
                submit={(enabled) => play("create", undefined, enabled)}
              >
                Create room
              </Enrollment>
            </article>
          </div>
        </>
      )}
      <footer>
        {app
          ? remote
            ? "Use a Sepolia test wallet."
            : "Use a local development wallet."
          : "Switch seats at the top to play all six roles in this browser."}{" "}
        Test credits have no monetary value.{" "}
        {!app && (
          <>Operator revenue · {lobby?.balances.deployer ?? 0} test CTSI</>
        )}
      </footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
