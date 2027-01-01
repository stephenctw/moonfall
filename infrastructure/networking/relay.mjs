// Loopback only. No transcripts, audio files or game commands.
import { readArchive } from "../cartesi/archive.ts";
import { canSpeak, canWhisper, canText, discussionEnds } from "./speech.mjs";
import { profileStore } from "./profiles.mjs";
import { waitingRelay } from "./waiting.mjs";
import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { hexToString, verifyMessage } from "viem";
const app = process.env.VITE_APP;
const origin = process.env.CHAT_ORIGIN;
const nodeUrl = process.env.VITE_NODE_URL || "http://127.0.0.1:6751";
if (
  origin &&
  (!app ||
    new URL(origin).protocol !== "https:" ||
    new URL(nodeUrl).protocol !== "https:")
)
  throw Error("Public chat requires a wallet application and HTTPS");
const port = app ? 5174 : Number(process.env.MOONFALL_TEST_PORT || 5173);
const server = new WebSocketServer({
  host: "127.0.0.1",
  port: port + 100,
  maxPayload: 4096,
});
// Bounded off-chain cache of the public membership needed after a settlement.
const closed = new Map();
async function inspect(room) {
  const prior = closed.get(room);
  if (prior && discussionEnds(prior) > Date.now() / 1000) return prior;
  closed.delete(room);
  const response = app
    ? await fetch(nodeUrl + "/inspect/" + app, {
        method: "POST",
        signal: AbortSignal.timeout(6000),
        headers: { "Content-Type": "application/octet-stream" },
        body: room,
      })
    : await fetch(`http://127.0.0.1:${port}/inspect`, {
        method: "POST",
        signal: AbortSignal.timeout(6000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game: room }),
      });
  const result = await response.json();
  const game = app
    ? JSON.parse(hexToString(result.reports[0].payload))
    : result;
  if (!response.ok || game.error) throw Error("Inspect unavailable");
  if (app && game.settled === true && game.id === room) {
    const archive = await readArchive(nodeUrl, app, game);
    const view = {
      id: room,
      phase: "closed",
      moderator: archive.moderator,
      keys: archive.keys,
      result: { time: archive.result.time, roles: !!archive.result.roles },
    };
    if (closed.size >= 100) closed.delete(closed.keys().next().value);
    closed.set(room, view);
    return view;
  }
  return game;
}
const profiles = profileStore(app);
const waiting = waitingRelay(
  app,
  async (id) => (await inspect("?" + JSON.stringify({ room: id }))).exists,
  profiles.save,
);
// Practice can advance independently of the relay host clock.
function chatTime(game) {
  return !app && Number.isSafeInteger(game.now)
    ? game.now
    : Math.floor(Date.now() / 1000);
}
async function member(room, actor) {
  const game = await inspect(room);
  return (
    game.id === room &&
    !!game.keys?.[actor] &&
    (game.phase !== "closed" || chatTime(game) < discussionEnds(game))
  );
}
server.on("connection", (socket, req) => {
  socket.on("error", () => socket.terminate());
  if (
    origin
      ? req.headers.origin !== origin
      : !new RegExp("^http://(127[.]0[.]0[.]1|localhost):" + port + "$").test(
          req.headers.origin,
        )
  )
    return socket.close();
  if (/^\/profiles\/[a-z0-9-]{1,32}$/.test(req.url)) {
    socket.send(JSON.stringify(profiles.read(req.url.split("/")[2]) ?? null));
    return socket.close();
  }
  if (req.url === "/waiting") return waiting(socket);
  const [room, actor] = req.url.slice(1).split("/");
  if (!/^[a-z0-9-]{1,32}$/.test(room) || !/^0x[a-f0-9]{40}$/.test(actor))
    return socket.close();
  const challenge =
    "Join Moonfall chat for " +
    room +
    " on " +
    (app || "local") +
    " · " +
    randomUUID();
  const emit = (data) => socket.send(JSON.stringify(data));
  emit({ challenge });
  // Reuse one short-lived inspection for consecutive microphone frames.
  let voiceState,
    refreshAt = 0;
  let authenticating = false,
    remaining = 70;
  const timer = setInterval(() => {
    remaining = 70;
  }, 1000);
  const recheck = setInterval(async () => {
    if (!socket.room) return socket.close();
    try {
      if (!(await member(room, actor))) socket.close();
    } catch {
      socket.close();
    }
  }, 30000);
  socket.on("close", () => {
    clearInterval(timer);
    clearInterval(recheck);
  });
  socket.on("message", async (data, binary) => {
    try {
      if (--remaining < 0) return socket.close();
      if (!socket.room) {
        if (authenticating) return;
        authenticating = true;
        if (
          app &&
          !(await verifyMessage({
            address: actor,
            message: challenge,
            signature: data.toString(),
          }))
        )
          return socket.close();
        if (!(await member(room, actor))) return socket.close();
        socket.room = room;
        socket.actor = actor;
        emit({ joined: true });
        return;
      }
      if (binary && data.length !== 1024) return;
      if (!binary && data.toString().startsWith("!pack:")) {
        const [, to, box] = data.toString().split(":");
        if (
          !/^[a-f0-9]{58,1700}$/.test(box) ||
          !canWhisper(await inspect(room), actor, to)
        )
          return;
        for (const peer of server.clients) {
          if (
            peer.room === room &&
            peer.actor === to &&
            peer.readyState === WebSocket.OPEN
          )
            peer.send(JSON.stringify({ actor, box }));
        }
        return;
      }
      if (!binary || Date.now() >= refreshAt) {
        voiceState = inspect(room);
        refreshAt = Date.now() + 500;
      }
      const snapshot = await voiceState;
      if (!(binary ? canSpeak : canText)(snapshot, actor, chatTime(snapshot)))
        return;
      const text = binary ? "" : data.toString().trim().slice(0, 400);
      if (!binary && !text) return;
      for (const peer of server.clients) {
        if (
          peer.room !== room ||
          peer.readyState !== WebSocket.OPEN ||
          peer.bufferedAmount > 65536
        )
          continue;
        if (binary) {
          if (peer !== socket)
            peer.send(
              Buffer.concat([Buffer.from(actor.slice(2), "hex"), data]),
            );
        } else peer.send(JSON.stringify({ actor, text }));
      }
    } catch {
      socket.close();
    }
  });
});
