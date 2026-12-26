import { Alerts } from "./Alerts";
import { Transactions } from "./Transactions";
import { Funds } from "./Funds";
import { remote, realFunds, unit } from "./deployment";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  app,
  connect,
  discardRoom,
  storedRooms,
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
    [released, release] = useState(""),
    [lookup, search] = useState(""),
    [lobby, list] = useState<Lobby>(),
    [offline, connection] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [level, tier] = useState(0),
    [gas, setGas] = useState(1),
    [rate, setRate] = useState(125000),
    [room, edit] = useState(""),
    [page, turnPage] = useState(0),
    [history, historyPage] = useState(0),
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
  const clock = React.useRef(0);
  useEffect(() => {
    const tick = setInterval(() => {
      if (clock.current)
        setNow(Math.floor((Date.now() - clock.current) / 1000));
    }, 1000);
    return () => clearInterval(tick);
  }, []);
  const offset = React.useRef(0);
  const [revision, update] = useState(0);
  useEffect(() => {
    const refresh = () => update((v) => v + 1);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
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
    let cached: Game | undefined;
    async function refresh() {
      try {
        const keys = storedRooms();
        const watch = keys.slice(offset.current, offset.current + 64);
        offset.current =
          offset.current + 64 >= keys.length ? 0 : offset.current + 64;
        const data: Lobby = await inspect("", undefined, {
          who,
          page,
          history,
          mine,
          room: id,
          watch,
        });
        if (!active) return;
        for (const cleared of data.cleared) discardRoom(cleared);
        if (page !== data.page) turnPage(data.page);
        list(data);
        const offsetMs = Date.now() - data.now * 1000;
        clock.current =
          app && clock.current ? Math.min(clock.current, offsetMs) : offsetMs;
        setNow(Math.floor((Date.now() - clock.current) / 1000));
        const detail =
          id && data.exists ? await inspect(id, cached) : undefined;
        if (active) {
          connection("");
          if (detail?.settled || detail?.replay) discardRoom(id);
          if (detail?.settled) {
            setGame(undefined);
            release(id);
            open("");
            return;
          }
          cached = detail;
          setGame(detail);
        }
      } catch (e) {
        if (active) connection(String(e));
      }
      if (active) timer = window.setTimeout(refresh, app ? 3500 : 1000);
    }
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, revision, who, page, mine, history]);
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
        action === "create" ? stake : action === "join" ? g?.stake || 0 : 0;
      if (debit && (!lobby || (lobby.balances[who] ?? lobby.initial) < debit))
        throw Error("Insufficient available CTSI for this room.");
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
            ? await register(game, who, action === "join" && !!g?.moderator)
            : await value,
        },
        g,
        optIn,
      );
      if (action === "create") {
        release("");
        open(game);
        edit("");
      }
    });
  }
  useEffect(() => {
    historyPage(0);
    turnPage(0);
  }, [who]);
  const pending = lobby?.turns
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
  const games = lobby?.games || [];
  return (
    <main>
      <header>
        <strong onClick={() => open("")}>☾ Moonfall</strong>
        <small>
          {remote
            ? realFunds
              ? "Ethereum mainnet · Real CTSI"
              : "Dave · Sepolia"
            : app
              ? "Dave · Local chain"
              : "Local practice"}
        </small>
        <div className="wallet">
          {who && lobby && (
            <span>
              {lobby.balances[who] ?? lobby.initial} {unit}
            </span>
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
      {who && <Alerts key={who} room={pending} now={now} />}
      {offline && <aside role="alert">Refreshing game state… {offline}</aside>}
      {app && who && <Transactions who={who} />}
      {app && who && lobby && who in lobby.balances && !id && (
        <Funds key={who} {...{ who, lobby, busy, run, history, historyPage }} />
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
            <p>
              Four villagers. One wolf. One moderator. All six seats enter the
              draw.
            </p>
          </section>
          <div className="layout">
            <section>
              {released && (
                <p role="status">
                  Practice credits released · {released} cleared
                </p>
              )}
              {app && (
                <details>
                  <summary>Review a settled match</summary>
                  <label>
                    Room ID
                    <input
                      value={lookup}
                      onChange={(e) =>
                        search(e.target.value.trim().toLowerCase())
                      }
                    />
                  </label>
                  <button
                    disabled={busy || !/^[a-z0-9-]{1,32}$/.test(lookup)}
                    onClick={() =>
                      run(async () => {
                        const archived = await inspect(lookup);
                        if (!archived?.replay)
                          throw Error("No settled match found");
                        setGame(archived);
                        open(lookup);
                      })
                    }
                  >
                    Load replay
                  </button>
                </details>
              )}
              <div className="bar">
                <h2>Game rooms</h2>
                <button
                  className="back"
                  onClick={() => {
                    show(!mine);
                    turnPage(0);
                  }}
                >
                  {mine ? "Show all" : "My games"}
                </button>
              </div>
              {lobby && lobby.total > lobby.pageSize && (
                <div className="bar">
                  <button
                    className="back"
                    disabled={!page}
                    onClick={() => turnPage(page - 1)}
                  >
                    Previous
                  </button>
                  Page {page + 1} of {Math.ceil(lobby.total / lobby.pageSize)}
                  <button
                    className="back"
                    disabled={(page + 1) * lobby.pageSize >= lobby.total}
                    onClick={() => turnPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
              {!games.length && (
                <article>
                  <h3>No rooms yet</h3>
                  <p>Create a room to enter the draw.</p>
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
                      {r.stake ? r.stake + " " + unit : "Free"}{" "}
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
              <h2>Start a game</h2>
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
                      {n ? n * minimum + " " + unit : "Free"}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {stake
                  ? "Each seat · " + stake + " " + unit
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
                      cost the full deposit. Host fee · {(stake * 4) / 100} CTSI
                      per seat once the room fills. Estimated net · Villager +
                      {(stake * 16) / 100 - fee}, wolf +
                      {(stake * 76) / 100 - fee}, moderator +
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
        {realFunds ? (
          "Ethereum mainnet. Stakes, forfeitures and gas cost real funds."
        ) : (
          <>
            {app
              ? remote
                ? "Use a Sepolia test wallet."
                : "Use a local development wallet."
              : "Switch seats at the top to play all six roles in this browser."}{" "}
            Test credits have no monetary value.
          </>
        )}
        {!app && (
          <>Operator revenue · {lobby?.balances.deployer ?? 0} test CTSI</>
        )}
      </footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
