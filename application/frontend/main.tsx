import { funded, eligible, shortfall } from "../readiness";
import { CartesiCredit } from "./CartesiCredit";
import { History, remember, rememberSettled } from "./History";
import { Guide } from "./Guide";
import { Icon } from "./Village";
import { Ambience } from "./Scene";
import { Invite, Avatar, useProfile } from "./Social";
import { Alerts } from "./Alerts";
import { Transactions } from "../../infrastructure/wallet/Transactions";
import { formatEther } from "viem";
import { Funds, credit } from "../../infrastructure/tokens/Funds";
import {
  app,
  remote,
  realFunds,
  unit,
} from "../../infrastructure/deployment/deployment";
import React, { useEffect, useState } from "react";
import { bestRoom, matchesReservation } from "../readiness";
import { GasReturn } from "../../infrastructure/sessions/GasReturn";
import { createRoot } from "react-dom/client";
import { type Game, type Lobby } from "./model";
import { connect, provider } from "../../infrastructure/wallet/client";
import {
  retireRoom,
  discardPrepared,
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
import { CreateRoom, useRoomSettings } from "./CreateRoom";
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
function App({
  menu,
  pool,
}: {
  menu?: React.ReactNode;
  pool?: React.ReactNode;
}) {
  const [who, choose] = useState(app ? "" : demos[0]),
    [id, open] = useState(/^[a-z0-9-]{1,32}$/.test(initial) ? initial : ""),
    [avatar, decorate] = useState(""),
    [g, setGame] = useState<Game>(),
    [released, release] = useState(""),
    [lookup, search] = useState(""),
    [lobby, list] = useState<Lobby>(),
    [offline, connection] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [page, turnPage] = useState(0),
    [history, historyPage] = useState(0),
    [mine, show] = useState(false);
  const watch = id === initial && query.get("watch") === "1";
  const waiting = useWaiting(watch ? "" : who, g?.id === id ? id : "");
  // Restore only the last active seat in this tab, with the same connected wallet.
  const resumeKey = "moonfall-resume/" + app;
  useEffect(() => {
    if (!app || !provider || watch) return;
    let live = true;
    const saved = sessionStorage.getItem(resumeKey);
    if (!saved) return;
    const [owner, room] = saved.split("/");
    void provider
      .request({ method: "eth_accounts" })
      .then(async (accounts) => {
        if (
          accounts[0]?.toLowerCase() !== owner ||
          !room ||
          (initial && room !== initial)
        )
          return;
        const detail = await inspect(room);
        if (live && detail.keys?.[owner] && detail.phase !== "closed") {
          choose(owner);
          open(room);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!app || !who || watch || !g || g.id !== id || !g.keys[who]) return;
    if (g.phase !== "closed") sessionStorage.setItem(resumeKey, who + "/" + id);
    else if (sessionStorage.getItem(resumeKey) === who + "/" + id)
      sessionStorage.removeItem(resumeKey);
  }, [who, id, g?.phase, g?.id, g?.keys[who]]);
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
  const settings = useRoomSettings();
  const { room, edit, capacity, discussion, stake, fee, registration } =
    settings;
  const { lag } = registration;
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
  const [disconnected, disconnect] = useState(!navigator.onLine);
  const [revision, update] = useState(0);
  useEffect(() => {
    const refresh = () => {
      disconnect(!navigator.onLine);
      update((v) => v + 1);
    };
    window.addEventListener("offline", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("offline", refresh);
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
          if (detail?.phase === "closed") {
            retireRoom(detail.id);
            remember(detail, who);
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
  const reserved = waiting.rooms.find((r) => r.id === id);
  const expected = waiting.terms.get(id + "/" + who);
  const changed = !!(
    app &&
    g?.id === id &&
    g.phase === "lobby" &&
    !g.keys[who] &&
    expected &&
    !matchesReservation(expected, g)
  );
  const account = who && lobby && who in lobby.balances ? lobby : undefined;
  const needsDeposit =
    !!app && !!who && (!account || credit(account, who) === 0n);
  const registering =
    g?.id === id
      ? g.phase === "lobby" && !g.keys[who]
        ? g
        : undefined
      : reserved;
  const gap =
    account &&
    registering &&
    !watch &&
    (g?.id !== id || eligible(g.roster, who))
      ? shortfall(credit(account, who), registering.stake)
      : 0n;
  function unsafe(amount: number, size: number) {
    if (needsDeposit) return true;
    return (
      !!amount &&
      (!lobby ||
        (lobby.balances[who] ?? lobby.initial) < amount ||
        registration.unsafe(amount, size))
    );
  }
  function quickMatch() {
    return run(async () => {
      const terms = { stake, fee, capacity, discussion };
      const match = bestRoom(
        waiting.rooms,
        terms,
        who,
        Math.floor(Date.now() / 1000),
      );
      const target = match ?? {
        ...terms,
        revision: "new",
        id: "quick-" + crypto.randomUUID().slice(0, 20),
      };
      await waiting.reserve(
        match ? "join" : "create",
        who,
        target,
        alias,
        avatar,
      );
      open(target.id);
    });
  }
  function reserveRoom(
    action: "create" | "join" | "leave" | "ready" | "unready",
  ) {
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
      if (
        app &&
        action === "join" &&
        !expected &&
        g?.roster?.length &&
        !window.confirm(
          [
            "No saved room confirmation. Review the registered game before signing.",
            game +
              " · " +
              g.stake +
              " " +
              unit +
              " · " +
              g.discussion +
              "s discussion · fee estimate " +
              g.fee,
            ...g.roster,
          ].join("\n"),
        )
      )
        throw Error("Registration cancelled.");
      if (action === "join" && changed)
        throw Error("Registered terms differ from the confirmed reservation.");
      if (
        app &&
        action === "create" &&
        (!start ||
          !expected ||
          !matchesReservation(expected, { ...start, roster: start.players }))
      )
        throw Error("Confirm the latest roster first.");
      if (!/^[a-z0-9-]{1,32}$/.test(game))
        throw Error("Use 1–32 letters, numbers or hyphens");
      const debit = start?.stake ?? (action === "join" ? g?.stake || 0 : 0);
      if ((action === "create" || action === "join") && needsDeposit)
        throw Error("Deposit CTSI through the Portal before registering.");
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
        await registration.verifyMargin(debit, start?.capacity ?? g?.capacity);
        if (start) {
          const view = await inspect("", undefined, {
            room: game,
            wallets: start.players,
          });
          if (app && !start.players.every((p) => funded(view, p, debit)))
            throw Error(
              "Waiting for every reserved wallet to fund its L2 balance.",
            );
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
          roster:
            start?.players ??
            (action === "join" && g?.roster?.length ? g.roster : undefined),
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
    }).finally(() => {
      if (optIn) discardPrepared(start?.id ?? id, who);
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
      : "Moonfall";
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
        <div className="brand-stack">
          <button className="brand" onClick={() => open("")}>
            <Icon id="moon" />
            Moonfall
          </button>
          <CartesiCredit />
        </div>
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
          {!app && who && lobby && (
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
        <div className="l2-strip" aria-label="L2 balance">
          {!who && pool ? (
            pool
          ) : (
            <strong>
              L2 available ·{" "}
              {account
                ? formatEther(credit(account, who)) + " " + unit
                : who
                  ? "Loading…"
                  : "Connect a wallet"}
            </strong>
          )}
          {account && (
            <>
              <span>{account.locked} locked</span>
              <button
                className="quiet"
                onClick={() => {
                  const panel =
                    document.querySelector<HTMLDetailsElement>("#portal");
                  if (panel) {
                    panel.open = true;
                    panel.scrollIntoView({ block: "center" });
                  }
                }}
              >
                Deposit / withdraw
              </button>
            </>
          )}
          {offline && <span>Last known balance</span>}
        </div>
      )}
      {app && registering && account && gap > 0n && (
        <article>
          <strong>
            This seat requires {registering.stake} {unit}. You have{" "}
            {formatEther(credit(account, who))} available.
          </strong>
          <button
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("moonfall-topup", { detail: formatEther(gap) }),
              )
            }
          >
            Deposit {formatEther(gap)} more {unit}
          </button>
        </article>
      )}
      {gap === 0n && needsDeposit && account && !g?.keys[who] && (
        <p>
          Deposit CTSI from L1 through the Portal before registering.
          Reservations remain free.
        </p>
      )}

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
      {(disconnected || offline) && (
        <aside className="lost-link" role="alert">
          Connection interrupted. Deadlines keep running. Reconnecting…{" "}
          {offline}
          <button onClick={() => update((v) => v + 1)}>Refresh now</button>
        </aside>
      )}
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
      {app && who && <GasReturn key={who} who={who} busy={busy} />}
      {app && who && <Transactions who={who} />}
      {app && who && lobby && who in lobby.balances && (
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
            <Guide pack={(g?.capacity ?? reserved?.capacity) === 9} />
          </div>
          <Invite key={id} id={id} />
          {app && g?.id === id && g.moderator && g.phase !== "closed" && (
            <p>
              Moderator ·{" "}
              {!waiting.live
                ? "Checking relay…"
                : waiting.live.present.includes(g.moderator)
                  ? "Connected"
                  : "No recent heartbeat"}{" "}
              ·{" "}
              {g.pending.includes(g.moderator)
                ? "Action due"
                : "Waiting for players"}
              {!watch &&
                who === g.moderator &&
                waiting.live &&
                !waiting.live.present.includes(who) && (
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() =>
                      run(() =>
                        waiting.reserve("online", who, {
                          ...g,
                          revision: "new",
                        }),
                      )
                    }
                  >
                    Confirm presence with wallet
                  </button>
                )}
            </p>
          )}
          {app &&
            !watch &&
            g?.id === id &&
            g.phase === "closed" &&
            Object.keys(g.keys).length === g.capacity &&
            g.keys[who] && (
              <details>
                <summary>Rematch with friends</summary>
                <p>
                  Vote off-chain for 30 minutes. Voting does not lock tokens.
                  Creating a rematch invites the same wallets. Everyone
                  registers again and roles are redrawn.
                </p>
                <p>
                  {
                    Object.keys(g.keys).filter(
                      (p) => waiting.live?.votes[p] === "yes",
                    ).length
                  }
                  /{g.capacity} want another game ·{" "}
                  {
                    Object.keys(g.keys).filter(
                      (p) => waiting.live?.votes[p] === "no",
                    ).length
                  }{" "}
                  finished · Your vote {waiting.live?.votes[who] ?? "pending"}
                </p>
                <div className="bar">
                  {(["again", "done"] as const).map((action) => (
                    <button
                      key={action}
                      disabled={busy || !waiting.online}
                      onClick={() =>
                        run(() =>
                          waiting.reserve(action, who, {
                            ...g,
                            revision: "new",
                            invited: Object.keys(g.keys),
                          }),
                        )
                      }
                    >
                      {action === "again" ? "Play again" : "Done for now"}
                    </button>
                  ))}
                </div>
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
          {changed && (
            <aside role="alert">
              Registration blocked. This roster, stake, fee or discussion time
              differs from your confirmed reservation.
            </aside>
          )}
          <PlayerNames.Provider
            value={
              reserved?.names ?? profile?.names ?? waiting.rosters.get(id) ?? {}
            }
          >
            {g?.id === id ? (
              <Table
                rate={settings.rate}
                key={id + who}
                blocked={
                  changed ||
                  !eligible(g.roster, who) ||
                  unsafe(g.stake, g.capacity)
                }
                withdrawal={watch ? undefined : lobby?.withdrawals[who]?.[0]}
                avatars={reserved?.avatars ?? profile?.avatars}
                watch={watch}
                {...{
                  g,
                  who: watch ? "" : who,
                  play,
                  busy,
                  now,
                  reserve: registration.reserveFor(g.capacity),
                }}
              />
            ) : reserved ? (
              <Waiting
                key={id + who}
                room={reserved}
                nameField={nameField}
                who={watch ? "" : who}
                busy={busy || !waiting.online}
                disabled={unsafe(reserved.stake, reserved.capacity) || !who}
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
          {app && (
            <details className="journey">
              <summary>
                First game ·{" "}
                {!who
                  ? "Connect a wallet"
                  : needsDeposit
                    ? "Fund your seat"
                    : "Choose a room"}
              </summary>
              <ol>
                <li>
                  Get {unit} and gas on{" "}
                  {remote
                    ? realFunds
                      ? "Ethereum mainnet"
                      : "Sepolia"
                    : "local Anvil"}
                  . {playDevnet ? "Bot modes use shared Anvil wallets." : ""}
                </li>
                <li>
                  Use Deposit / withdraw to approve the exact amount, then
                  deposit through the Portal. Wait for L2 credit.
                </li>
                <li>
                  Reserve a seat, check the roster and register once everyone is
                  funded. Save a seat backup.
                </li>
                <li>
                  Play with this tab open. Turn alerts can notify you at the
                  start and at 30 and 10 seconds remaining.
                </li>
                <li>
                  Review revealed roles, orders and earnings after audit. Follow
                  Blockchain activity for Dave finality.
                </li>
                <li>
                  Reuse your L2 balance or request a withdrawal. Claim the
                  voucher when the proof is ready.
                </li>
              </ol>
            </details>
          )}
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
            <CreateRoom
              settings={settings}
              nameField={nameField}
              disabled={!who || !waiting.online || busy}
              quick={() => void quickMatch()}
              create={() => void reserveRoom("create")}
            />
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
