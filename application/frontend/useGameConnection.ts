import { remember, rememberSettled } from "./History";
import { app } from "../../infrastructure/deployment/deployment";
import React, { useEffect, useState } from "react";
import { type Game, type Lobby } from "./model";
import { provider } from "../../infrastructure/wallet/client";
import {
  retireRoom,
  discardRoom,
  storedRooms,
} from "../../infrastructure/sessions/signers";
import { demos } from "../../infrastructure/networking/players";
import { inspect } from "../../infrastructure/cartesi/network";
import { retainUntilFinal } from "../../infrastructure/cartesi/safety";
import { TurnClock } from "./turnClock";
import { duration, urgency } from "./Deadline";
const query = new URLSearchParams(location.search);
const initial = query.get("room") ?? "";
export function useGameConnection() {
  const [who, choose] = useState(app ? "" : demos[0]),
    [id, open] = useState(/^[a-z0-9-]{1,32}$/.test(initial) ? initial : ""),
    [g, setGame] = useState<Game>(),
    [released, release] = useState(""),
    [lobby, list] = useState<Lobby>(),
    [offline, connection] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [page, turnPage] = useState(0),
    [history, historyPage] = useState(0),
    [mine, show] = useState(false);
  const watch = id === initial && query.get("watch") === "1";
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
  const [clock] = useState(() => new TurnClock());
  const [{ now, stale }, setTime] = useState(() => clock.read());
  useEffect(() => {
    const tick = setInterval(() => {
      setTime(clock.read());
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
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    provider?.on("chainChanged", refresh);
    return () => {
      window.removeEventListener("offline", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
      provider?.removeListener("chainChanged", refresh);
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
    const controller = new AbortController();
    let cached: Game | undefined;
    async function refresh() {
      try {
        const keys = storedRooms();
        const watch = keys.slice(offset.current, offset.current + 64);
        offset.current =
          offset.current + 64 >= keys.length ? 0 : offset.current + 64;
        const data: Lobby = await inspect(
          "",
          undefined,
          {
            who,
            page,
            history,
            resume: !!app && !id,
            mine,
            room: id,
            watch,
          },
          controller.signal,
        );
        if (!active) return;
        for (const cleared of data.cleared) {
          if (app) {
            void rememberSettled(cleared, who).catch(() => {});
            void retainUntilFinal(cleared).catch(() => {});
          } else discardRoom(cleared);
        }
        if (page !== data.page) turnPage(data.page);
        list(data);
        setTime(clock.observe(data.now));
        const detail =
          id && data.exists
            ? await inspect(id, cached, undefined, controller.signal)
            : undefined;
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
      controller.abort();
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
  return {
    setGame,
    who,
    choose,
    id,
    open,
    g,
    released,
    release,
    lobby,
    offline,
    error,
    warn,
    busy,
    page,
    turnPage,
    history,
    historyPage,
    mine,
    show,
    watch,
    now,
    stale,
    disconnected,
    update,
    run,
    pending,
  };
}
export type GameConnection = ReturnType<typeof useGameConnection>;
