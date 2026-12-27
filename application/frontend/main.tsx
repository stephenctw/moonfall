import { History, remember, rememberSettled } from "./History";
import { Guide, Icon } from "./Village";
import { Ambience } from "./Scene";
import { Invite, Avatar, useProfile } from "./Social";
import { Alerts } from "./Alerts";
import { Transactions } from "../../infrastructure/wallet/Transactions";
import { Funds } from "../../infrastructure/tokens/Funds";
import {
  app,
  remote,
  realFunds,
  unit,
} from "../../infrastructure/deployment/deployment";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Game, type Lobby } from "./model";
import { connect, provider } from "../../infrastructure/wallet/client";
import {
  discardRoom,
  storedRooms,
} from "../../infrastructure/sessions/signers";
import {
  demos,
  name,
  PlayerNames,
} from "../../infrastructure/networking/players";
import { inspect, send } from "../../infrastructure/cartesi/network";
import {
  Waiting,
  NameField,
  useWaiting,
  type WaitingRoom,
} from "../../infrastructure/networking/Waiting";
import { useRegistration } from "../../infrastructure/wallet/useRegistration";
import { retainUntilFinal } from "../../infrastructure/cartesi/safety";
import { Table } from "./Game";
import { duration, urgency } from "./Deadline";
import { downloadSeat } from "./Backup";
import { register } from "./crypto";
import "./theme.css";

const query = new URLSearchParams(location.search);
const initial = query.get("room") ?? "";
const playDevnet = import.meta.env.MODE === "devnet" && app && !remote;
function nextSeat(game: Game) {
  if (game.phase === "lobby") return demos.find((p) => !game.keys[p]);
  return game.pending[0];
}
function App({ menu }: { menu?: React.ReactNode }) {
  const [who, choose] = useState(app ? "" : demos[0]),
    [id, open] = useState(/^[a-z0-9-]{1,32}$/.test(initial) ? initial : ""),
    [capacity, size] = useState(6),
    [discussion, talk] = useState(app ? 30 : 0),
    [avatar, decorate] = useState(""),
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
  const waiting = useWaiting(who);
  const watch = id === initial && query.get("watch") === "1";
  const profile = useProfile(id, !!g && g.id === id);

  const [aliases, setAliases] = useState<Record<string, string>>({});
  const alias = aliases[who] ?? "";
  const nameField = (
    <>
      <Avatar value={avatar} change={decorate} />
      <NameField
        value={alias}
        change={(s) => setAliases({ ...aliases, [who]: s })}
      />
    </>
  );
  const registration = useRegistration(gas, rate);
  const { budget, reserve, lag } = registration;
  const fee = level ? reserve : 0;
  const minimum = Math.max(2500, Math.ceil(fee / 4) * 100);
  const stake = minimum * level;
  const unavailable =
    !!level &&
    (stake > 20000 || registration.unavailable || !Number.isSafeInteger(stake));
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
        for (const cleared of data.cleared) {
          if (app) {
            void rememberSettled(cleared, who).catch(() => {});
            void retainUntilFinal(cleared).catch(() => {});
          } else discardRoom(cleared);
        }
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
          if (!app && detail?.settled) discardRoom(id);
          if (detail?.settled) {
            setGame(undefined);
            release(id);
            open("");
            return;
          }
          if (detail?.phase === "closed") remember(detail, who);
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
  const reserved = waiting.rooms.find((r) => r.id === id);
  function unsafe(amount: number) {
    return (
      !!amount &&
      (!lobby ||
        (lobby.balances[who] ?? lobby.initial) < amount ||
        registration.unsafe(amount))
    );
  }
  function reserveRoom(action: "create" | "join" | "leave") {
    return run(async () => {
      const terms =
        action === "create"
          ? {
              id: room.trim().toLowerCase(),
              stake,
              fee,
              revision: "new",
              capacity,
              discussion,
            }
          : reserved;
      if (!terms) throw Error("Room unavailable");
      await waiting.reserve(
        action,
        who,
        terms,
        action === "leave" ? "" : alias,
        avatar,
      );
      open(action === "leave" ? "" : terms.id);
      if (action === "create") edit("");
    });
  }
  function play(
    action: string,
    value?: unknown,
    optIn = false,
    password?: string,
    start?: WaitingRoom,
  ) {
    return run(async () => {
      if (!who) throw Error("Connect MetaMask first");
      const game = start?.id ?? id;
      if (!/^[a-z0-9-]{1,32}$/.test(game))
        throw Error("Use 1–32 letters, numbers or hyphens");
      const debit = start?.stake ?? (action === "join" ? g?.stake || 0 : 0);
      if (debit && (!lobby || (lobby.balances[who] ?? lobby.initial) < debit))
        throw Error("Insufficient available CTSI for this room.");
      if (action === "create" || action === "join") {
        if (
          action === "create" &&
          (!start ||
            start.players.length !== start.capacity ||
            start.players[0] !== who)
        )
          throw Error("All reservations are required");
        await registration.verifyMargin(debit);
        if (start) {
          const view = await inspect("", undefined, { room: game });
          if (view.exists) throw Error("This room name is already in use");
          await waiting.reserve("begin", who, start);
        }
      }
      const payload = ["join", "create"].includes(action)
        ? await register(game, who, action === "join" && !!g?.moderator)
        : await value;
      if (password && (action === "join" || action === "create")) {
        const pub =
          typeof payload === "string"
            ? payload
            : (payload as { key: string }).key;
        await downloadSeat({ id: game, keys: { [who]: pub } }, who, password);
      }
      await send(
        who,
        {
          version: 1,
          game,
          action,
          stake: debit,
          capacity: start?.capacity ?? g?.capacity,
          discussion: start?.discussion ?? g?.discussion,
          fee: start?.fee ?? (action === "join" ? g!.fee : 0),
          turn: action === "create" ? 1 : g?.turn,
          value: payload,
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
  const next =
    g?.id === id
      ? nextSeat(g)
      : reserved &&
        (reserved.players.length === reserved.capacity
          ? reserved.players[0]
          : demos.find((p) => !reserved.players.includes(p)));
  const games = lobby?.games || [];
  return (
    <main>
      <header>
        <button className="brand" onClick={() => open("")}>
          <Icon id="moon" />
          Moonfall
        </button>
        <small className="mode">
          {remote
            ? realFunds
              ? "Ethereum mainnet · Real CTSI"
              : "Dave · Sepolia"
            : app
              ? "Dave · Devnet"
              : "Local practice"}
        </small>
        <div className="wallet">
          <Ambience />
          {who && <Alerts key={who} room={pending} now={now} />}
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

      {app && (
        <p className="node-state">
          {lag === undefined
            ? "Checking node sync · paid registration paused"
            : "Input scan · " +
              lag +
              " blocks behind " +
              (remote ? "Ethereum" : "Anvil")}
        </p>
      )}
      {!waiting.online && (
        <p role="status">
          Waiting room relay offline. Existing matches remain playable.
        </p>
      )}
      {offline && <aside role="alert">Refreshing game state… {offline}</aside>}
      {lobby && lobby.turns.length > 1 && (
        <details>
          <summary>Pending actions · {lobby.turns.length}</summary>
          {lobby.turns.map((t) => (
            <button className="room" key={t.id} onClick={() => open(t.id)}>
              {t.id} · {t.phase} · {duration(Math.max(0, t.deadline - now))}
            </button>
          ))}
        </details>
      )}
      {app && who && !id && (
        <History key={"history-" + who} who={who} open={open} />
      )}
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
          <div className="room-nav">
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
            <Guide />
          </div>
          <Invite key={id} id={id} />
          {app &&
            !watch &&
            g?.id === id &&
            g.phase === "closed" &&
            Object.keys(g.keys).length === g.capacity &&
            g.keys[who] && (
              <details>
                <summary>Rematch with friends</summary>
                <p>
                  Reserve a new room for the same wallets. On-chain registration
                  remains public. Share the new invite with your table. Everyone
                  registers again and roles are redrawn.
                </p>
                {nameField}
                <button
                  disabled={busy || !waiting.online}
                  onClick={() =>
                    run(async () => {
                      const next = "again-" + crypto.randomUUID().slice(0, 20);
                      await waiting.reserve(
                        "create",
                        who,
                        {
                          id: next,
                          stake: g.stake,
                          fee: g.fee,
                          capacity: g.capacity,
                          discussion: g.discussion,
                          invited: Object.keys(g.keys),
                          revision: "new",
                        },
                        alias,
                        avatar,
                      );
                      open(next);
                    })
                  }
                >
                  Create rematch
                </button>
              </details>
            )}
          <PlayerNames.Provider
            value={
              reserved?.names ?? profile?.names ?? waiting.rosters.get(id) ?? {}
            }
          >
            {g?.id === id ? (
              <Table
                key={id + who}
                blocked={unsafe(g.stake)}
                withdrawal={watch ? undefined : lobby?.withdrawals[who]?.[0]}
                avatars={reserved?.avatars ?? profile?.avatars}
                watch={watch}
                {...{ g, who: watch ? "" : who, play, busy, now, reserve }}
              />
            ) : reserved ? (
              <Waiting
                key={id + who}
                room={reserved}
                nameField={nameField}
                who={watch ? "" : who}
                busy={busy || !waiting.online}
                disabled={unsafe(reserved.stake) || !who}
                onAction={reserveRoom}
                onStart={(opt, password) =>
                  play("create", undefined, opt, password, reserved)
                }
              />
            ) : (
              <p>
                Checking for registration… If the waiting room expired or
                disconnected, return to All rooms.
              </p>
            )}
          </PlayerNames.Provider>
        </>
      ) : (
        <>
          <section className="hero">
            <small>Werewolf · 6 or 9 seats</small>
            <h1>Find the wolf.</h1>
            <p>Classic has one wolf. Pack has two.</p>
            <Guide demo={!!playDevnet} />
          </section>
          {menu}
          <div className="layout lobby">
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
                <h2>
                  <Icon id="people" /> Game rooms
                </h2>
                <button
                  className="quiet"
                  aria-pressed={mine}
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
              {waiting.rooms
                .filter(
                  (r) =>
                    !games.some((g) => g.id === r.id) &&
                    (!mine || r.players.includes(who)),
                )
                .map((r) => (
                  <button
                    key={r.id}
                    className="room"
                    onClick={() => open(r.id)}
                  >
                    <div>
                      {r.id}
                      {r.invited?.length ? " · Rematch" : ""}
                      <p>
                        {r.players.length}/{r.capacity} ready ·{" "}
                        {r.stake ? r.stake + " " + unit : "Free"}
                      </p>
                    </div>
                    <small>
                      {r.starting
                        ? "Starting"
                        : r.players.length === r.capacity
                          ? "Ready"
                          : "Waiting"}{" "}
                      →
                    </small>
                  </button>
                ))}
              {!games.length &&
                !waiting.rooms.some(
                  (r) => !mine || r.players.includes(who),
                ) && (
                  <article className="empty">
                    <Icon id="fire" />
                    <h3>{mine ? "No games of yours here" : "No rooms yet"}</h3>
                    <p>
                      {mine
                        ? "Show all rooms to find a seat."
                        : "Start a game to gather your village."}
                    </p>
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
                      {r.players.length}/{r.capacity} ·{" "}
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
                  <div className="occupancy">
                    <div aria-hidden="true">
                      {Array.from({ length: r.capacity }, (_, i) => (
                        <i
                          key={i}
                          className={i < r.players.length ? "filled" : ""}
                        />
                      ))}
                    </div>
                    <small>{r.status || r.phase} →</small>
                  </div>
                </button>
              ))}
            </section>
            <article className="create">
              <h2>
                <Icon id="add" /> Start a game
              </h2>
              {nameField}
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
                <select
                  disabled={capacity === 9}
                  value={level}
                  onChange={(e) => tier(+e.target.value)}
                >
                  {[0, 1, 2].map((n) => (
                    <option value={n} key={n}>
                      {n ? n * minimum + " " + unit : "Free"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Table size
                <select
                  value={capacity}
                  onChange={(e) => {
                    size(+e.target.value);
                    if (+e.target.value === 9) tier(0);
                  }}
                >
                  <option value="6">Classic · Six seats</option>
                  <option value="9">Pack · Nine seats · Free</option>
                </select>
              </label>
              <label>
                Discussion before voting
                <select
                  value={discussion}
                  onChange={(e) => talk(+e.target.value)}
                >
                  {[0, 15, 30, 60].map((s) => (
                    <option key={s} value={s}>
                      {s ? s + " seconds" : "Immediate voting"}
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
              <p>
                Reserve seats off-chain. No gas or stake until all are ready and
                registration begins.
              </p>
              <button
                disabled={
                  !who || !waiting.online || !room || busy || !!unavailable
                }
                onClick={() => reserveRoom("create")}
              >
                Create room
              </button>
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
          <span>
            Operator revenue · {lobby?.balances.deployer ?? 0} test CTSI
          </span>
        )}
      </footer>
    </main>
  );
}

const Devnet =
  import.meta.env.MODE === "devnet"
    ? React.lazy(() => import("./Showcase"))
    : null;
createRoot(document.getElementById("root")!).render(
  playDevnet && Devnet ? (
    <React.Suspense fallback={<p>Loading Devnet…</p>}>
      <Devnet lobby={App} />
    </React.Suspense>
  ) : (
    <App />
  ),
);
