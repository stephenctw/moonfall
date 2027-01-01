import { useChinese } from "./Language";
import { lastWords } from "../../infrastructure/networking/speech.mjs";
import { useEffect, useState } from "react";
import {
  decision,
  humanSeats,
  practice,
  type Mode,
  type Snapshot,
} from "./bots";
import { consensus, inspect } from "../../infrastructure/cartesi/network";
import { rpc } from "../../infrastructure/wallet/client";

import { role } from "./crypto";
import { useDiscussion } from "./DemoChat";
import { Game } from "./model";
import { turnTargets } from "./targets";
export function useDevnetMatch(mode: Mode, chosen: string[], capacity: number) {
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
  const zh = useChinese();
  const name = (p: string) => snapshot?.names[p] ?? p;
  const expired = !!g && now >= g.deadline;
  const discussing = g?.phase === "vote" && now < g.vote_opens;
  const who = g && !expired && !discussing ? decision(g, mode) : undefined;
  const farewell =
    g && lastWords(g).find((p: string) => humanSeats(g, mode).includes(p));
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
      farewell
        ? 15000
        : mode === "cheat" || mode === "wrongVillager"
          ? 850
          : 550,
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
  const options = g && who && secret ? turnTargets(g, who, secret, now) : [];
  const humans = g ? humanSeats(g, mode) : [];
  return {
    progress,
    snapshot,
    now,
    chain,
    error,
    fail,
    busy,
    secret,
    unlock,
    target,
    pick,
    chat,
    g,
    zh,
    name,
    expired,
    discussing,
    who,
    farewell,
    closed,
    submit,
    options,
    humans,
  };
}
