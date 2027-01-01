import { validTerms } from "../../application/economy.ts";
// A reservation never authorizes a game input, a session or a debit.
import { validInvite, cleanName, available, avatars } from "./names.ts";
import { randomUUID } from "node:crypto";
import { verifyMessage } from "viem";
import { WebSocket } from "ws";

export function waitingRelay(app, registered, save = () => {}) {
  const rooms = new Map(),
    clients = new Set();
  // A heartbeat is valid only on a socket that proved ownership of that wallet.
  const decisions = new Map();
  function broadcast() {
    const message = JSON.stringify({ rooms: [...rooms.values()] });
    for (const peer of clients) {
      if (peer.bufferedAmount > 262144) peer.terminate();
      else if (peer.readyState === WebSocket.OPEN) peer.send(message);
    }
  }
  // Keep ownership out of the broadcast payload. A disconnected browser
  // cannot fill a room indefinitely, or start one from a stale roster.
  const owners = new WeakMap();
  function dropOffline(room) {
    const seats = owners.get(room);
    const live = room.players.filter(
      (p) => seats.get(p)?.readyState === WebSocket.OPEN,
    );
    if (live.length === room.players.length) return false;
    for (const p of room.players)
      if (!live.includes(p)) {
        seats.delete(p);
        delete room.names[p];
        delete room.avatars[p];
      }
    room.players = live;
    room.ready = [];
    room.revision = randomUUID();
    if (!live.length) rooms.delete(room.id);
    return true;
  }
  const now = () => Math.floor(Date.now() / 1000);
  setInterval(async () => {
    let changed = false;
    for (const [id, r] of rooms) {
      if (r.expires <= now()) {
        rooms.delete(id);
        changed = true;
        continue;
      }
      if (!r.starting || r.checking) continue;
      r.checking = true;
      try {
        const exists = await registered(id);
        if (rooms.get(id) !== r) continue;
        if (exists) {
          save(r);
          rooms.delete(id);
          changed = true;
        } else if (r.starting <= now()) {
          r.starting = 0;
          r.ready = [];
          dropOffline(r);
          changed = true;
        }
      } catch {
        /* Poll again when the node recovers. */
      } finally {
        delete r.checking;
      }
    }
    if (changed) broadcast();
  }, 3000).unref();
  return (socket) => {
    clients.add(socket);
    socket.once("close", () => {
      clients.delete(socket);
      let changed = false;
      for (const room of rooms.values())
        if (!room.starting && dropOffline(room)) changed = true;
      if (changed) broadcast();
    });
    const verified = new Set();
    let alive = true;
    socket.on("pong", () => {
      alive = true;
    });
    let nonce = randomUUID(),
      working = false,
      requests = 0;
    const timer = setInterval(() => {
      requests = 0;
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, 10000);
    socket.once("close", () => clearInterval(timer));
    const reply = (error = "") => {
      nonce = randomUUID();
      if (socket.readyState === WebSocket.OPEN)
        socket.send(
          JSON.stringify({ nonce, error, rooms: [...rooms.values()] }),
        );
    };
    reply();
    socket.on("message", async (data) => {
      if (working || ++requests > 20) return socket.close();
      working = true;
      try {
        const {
          action,
          id,
          who,
          stake,
          fee,
          signature,
          revision,
          nickname = "",
          capacity = 6,
          discussion = 0,
          language = "",
          avatar = "",
          invited = [],
        } = JSON.parse(data.toString());
        if (action === "pulse") {
          if (!/^[a-z0-9-]{1,32}$/.test(id)) return;
          if (verified.has(who)) socket.seat = { id, who, time: now() };
          const present = [...clients]
            .filter((c) => c.seat?.id === id && c.seat.time > now() - 25)
            .map((c) => c.seat.who);
          const votes = decisions.get(id);
          socket.send(
            JSON.stringify({
              pulse: id,
              present,
              votes: votes?.expires > now() ? votes.values : {},
            }),
          );
          return;
        }
        if (
          ![
            "create",
            "join",
            "leave",
            "begin",
            "ready",
            "unready",
            "online",
            "again",
            "done",
          ].includes(action) ||
          typeof id !== "string" ||
          !/^[a-z0-9-]{1,32}$/.test(id) ||
          typeof who !== "string" ||
          !/^0x[a-f0-9]{40}$/.test(who) ||
          !validInvite(invited, capacity) ||
          (invited.length && !invited.includes(who)) ||
          !avatars.includes(avatar) ||
          ![6, 9].includes(capacity) ||
          ![0, 15, 30, 60].includes(discussion) ||
          !["", "en", "zh-Hant"].includes(language) ||
          !validTerms(capacity, stake, fee)
        )
          throw Error();
        const reserving = action === "create" || action === "join";
        if (
          reserving &&
          ((app && !nickname) || cleanName(nickname) !== nickname)
        )
          throw Error();
        const message = [
          "Moonfall waiting room only",
          app?.toLowerCase(),
          action,
          id,
          who,
          stake,
          fee,
          revision,
          nickname,
          capacity,
          discussion,
          avatar,
          invited.join(","),
          ...(language ? [language] : []),
          nonce,
        ].join(" / ");
        if (
          app &&
          (reserving || ["online", "again", "done"].includes(action)) &&
          !(await verifyMessage({ address: who, message, signature }))
        )
          throw Error();
        if (reserving || ["online", "again", "done"].includes(action)) {
          if (verified.size >= 16)
            verified.delete(verified.values().next().value);
          verified.add(who);
        }
        if (action === "online") return reply();
        if (action === "again" || action === "done") {
          if (invited.length !== capacity || !invited.includes(who))
            throw Error();
          const poll = decisions.get(id);
          const values = poll?.expires > now() ? poll.values : {};
          if (!values[who] && Object.keys(values).length >= capacity * 2)
            throw Error();
          values[who] = action === "again" ? "yes" : "no";
          decisions.set(id, { values, expires: now() + 1800 });
          if (decisions.size > 200)
            decisions.delete(decisions.keys().next().value);
          return reply();
        }
        if (action === "create" && (await registered(id))) throw Error();
        if (socket.readyState !== WebSocket.OPEN) return;
        const r = rooms.get(id);
        if (!reserving && (!r || owners.get(r).get(who) !== socket))
          throw Error();
        if (action === "create") {
          if (r || rooms.size >= 100 || revision !== "new") throw Error();
          rooms.set(id, {
            id,
            players: [who],
            created: now(),
            language,
            invited,
            capacity,
            discussion,
            avatars: { [who]: avatar },
            names: nickname ? { [who]: nickname } : {},
            stake,
            fee,
            expires: now() + 1800,
            ready: [],
            starting: 0,
            revision: randomUUID(),
          });
          owners.set(rooms.get(id), new Map([[who, socket]]));
        } else {
          if (
            !r ||
            revision !== r.revision ||
            r.expires <= now() ||
            r.starting ||
            invited.join(",") !== r.invited.join(",") ||
            language !== r.language ||
            capacity !== r.capacity ||
            discussion !== r.discussion ||
            stake !== r.stake ||
            fee !== r.fee
          )
            throw Error();
          if (action === "ready" || action === "unready") {
            if (r.players.length !== r.capacity || !r.players.includes(who))
              throw Error();
            r.ready = r.ready.filter((p) => p !== who);
            if (action === "ready") r.ready.push(who);
            broadcast();
            return reply();
          }
          if (action === "join") {
            r.ready = [];
            if (r.players.includes(who) || r.players.length >= r.capacity)
              throw Error();
            if (nickname) {
              if (!available(nickname, Object.values(r.names)))
                return reply("That name is already taken in this room.");
              r.names[who] = nickname;
            }
            r.players.push(who);
            r.avatars[who] = avatar;
            owners.get(r).set(who, socket);
          } else if (action === "leave") {
            if (!r.players.includes(who)) throw Error();
            r.ready = [];
            owners.get(r).delete(who);
            delete r.names[who];
            delete r.avatars[who];
            r.players = r.players.filter((p) => p !== who);
            if (!r.players.length) rooms.delete(id);
          } else {
            if (
              r.players.length !== r.capacity ||
              (app && !r.players.every((p) => r.ready.includes(p))) ||
              who !== r.players[0] ||
              r.players.some(
                (p) => owners.get(r).get(p)?.readyState !== WebSocket.OPEN,
              )
            )
              throw Error();
            r.starting = now() + 120;
            r.expires = Math.max(r.expires, r.starting);
          }
          r.revision = randomUUID();
        }
        broadcast();
        reply();
      } catch {
        reply(
          "Reservation changed or signature invalid. Check the roster and retry.",
        );
      } finally {
        working = false;
      }
    });
  };
}
