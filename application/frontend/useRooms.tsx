import { eligible, shortfall } from "../readiness";
import { Avatar, useProfile } from "./Social";
import { isAddress, zeroAddress } from "viem";
import { credit } from "../../infrastructure/tokens/transfers";
import { app } from "../../infrastructure/deployment/deployment";
import { useEffect, useState } from "react";
import { bestRoom, matchesReservation } from "../readiness";
import { type Game } from "./model";
import { demos } from "../../infrastructure/networking/players";
import { NameField } from "./lobby/Waiting";
import { useWaiting } from "../../infrastructure/networking/useWaiting";

import { useRoomSettings } from "./CreateRoom";
import type { GameConnection } from "./useGameConnection";
function nextSeat(game: Game) {
  if (game.phase === "lobby") return demos.find((p) => !game.keys[p]);
  return game.pending[0];
}
export function useRooms(connection: GameConnection) {
  const { who, id, open, g, lobby, mine, watch, run } = connection;
  const [avatar, decorate] = useState(""),
    [lookup, search] = useState("");
  const [privateRoom, restrict] = useState(false);
  const [guests, invite] = useState("");
  const [language, prefer] = useState("");
  const [searchTerm, filterRooms] = useState("");
  const [sizeFilter, filterSize] = useState(0);
  const [depositFilter, filterDeposit] = useState("");
  const waiting = useWaiting(watch ? "" : who, g?.id === id ? id : "");
  // Restore only the last active seat in this tab, with the same connected wallet.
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
  const addresses = guests
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  const invited = privateRoom
    ? [who, ...addresses.map((p) => p.toLowerCase())]
    : [];
  const validRoster =
    !privateRoom ||
    (addresses.every((p) => isAddress(p)) &&
      invited.length === capacity &&
      new Set(invited).size === capacity &&
      !invited.includes(zeroAddress) &&
      !!who);
  useEffect(() => {
    restrict(false);
    invite("");
  }, [who]);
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
      const terms = { stake, fee, capacity, discussion, language };
      const match = bestRoom(
        waiting.rooms.filter((r) => !language || r.language === language),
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
              invited,
              language,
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
      if (action === "create") {
        edit("");
        restrict(false);
        invite("");
      }
    });
  }
  const next =
    g?.id === id
      ? nextSeat(g)
      : reserved &&
        (reserved.players.length === reserved.capacity
          ? reserved.players[0]
          : demos.find((p) => !reserved.players.includes(p)));
  const pageGames = lobby?.games || [];
  const matchesFilter = (r: { id: string; capacity: number; stake: number }) =>
    r.id.includes(searchTerm.trim().toLowerCase()) &&
    (!sizeFilter || r.capacity === sizeFilter) &&
    (!depositFilter || (depositFilter === "paid") === !!r.stake);
  const games = pageGames.filter(matchesFilter);
  const availableRooms = waiting.rooms.filter(
    (r) =>
      (!r.invited?.length || r.invited.includes(who)) &&
      !pageGames.some((g) => g.id === r.id) &&
      (!mine || r.players.includes(who)) &&
      (r.players.includes(who) || !language || r.language === language) &&
      matchesFilter(r),
  );
  return {
    alias,
    avatar,
    addresses,
    waiting,
    settings,
    profile,
    reserved,
    expected,
    changed,
    account,
    needsDeposit,
    registering,
    gap,
    unsafe,
    language,
    prefer,
    privateRoom,
    restrict,
    guests,
    invite,
    validRoster,
    nameField,
    quickMatch,
    reserveRoom,
    searchTerm,
    filterRooms,
    sizeFilter,
    filterSize,
    depositFilter,
    filterDeposit,
    lookup,
    search,
    next,
    games,
    availableRooms,
    lag,
  };
}
export type Rooms = ReturnType<typeof useRooms>;
