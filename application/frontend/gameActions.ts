import type { Action } from "./model";
import { funded } from "../readiness";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { matchesReservation } from "../readiness";
import { discardPrepared } from "../../infrastructure/sessions/signers";
import { inspect, send } from "../../infrastructure/cartesi/network";
import { type WaitingRoom } from "../../infrastructure/networking/useWaiting";

import { downloadSeat } from "./Backup";
import { register } from "./crypto";
import type { GameConnection } from "./useGameConnection";
import type { Rooms } from "./useRooms";
export function gameActions(connection: GameConnection, rooms: Rooms) {
  const { who, id, open, g, release, lobby, run } = connection;
  const { waiting, expected, changed, needsDeposit } = rooms;
  const { registration, edit } = rooms.settings;
  function play(
    action: Action,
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
  return play;
}
