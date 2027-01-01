import { translate } from "../messages";
import type { Game } from "../model";
import { useChinese, localMessage } from "../Language";
import { teammate, wolfMessage } from "../crypto";
import {
  canText,
  canSpeak,
  canWhisper,
  lastWords,
  discussionEnds,
} from "../../../infrastructure/networking/speech.mjs";
import { app, chatUrl } from "../../../infrastructure/deployment/deployment";
import { useEffect, useRef, useState } from "react";
import { stringToHex } from "viem";
import { provider } from "../../../infrastructure/wallet/client";
import { usePlayerName } from "../../../infrastructure/networking/players";

type Line = { actor: string; text: string };

export function Chat({
  game,
  who,
  now,
}: {
  game: Game;
  who: string;
  now: number;
}) {
  const room = game.id;
  const latest = useRef(game);
  latest.current = game;
  const moderator = game.moderator === who;
  const closed = game.phase === "closed";
  const allowed = canText(game, who, now);
  const [mate, setMate] = useState("");
  const [privateLines, record] = useState<Line[]>([]);
  const [draft, compose] = useState("");
  useEffect(() => {
    let active = true;
    setMate("");
    record([]);
    compose("");
    if (
      game.capacity === 9 &&
      game.phase === "night" &&
      game.stage === "hunt" &&
      game.alive.includes(who)
    )
      teammate(game, who)
        .then((p) => {
          if (active && p && canWhisper(game, who, p)) setMate(p);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [game.turn, who]);
  const zh = useChinese();
  const whisper = mate && canWhisper(game, who, mate);
  const name = usePlayerName();
  if (!chatUrl) return null;
  const [lines, log] = useState<Line[]>([]),
    [text, edit] = useState(""),
    [state, status] = useState("Join chat"),
    [voice, enable] = useState(false),
    [error, warn] = useState("");
  const socket = useRef<WebSocket | null>(null);
  const context = useRef<AudioContext | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const schedule = useRef(new Map<string, number>());
  function stop() {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    context.current?.close();
    context.current = null;
    schedule.current.clear();
    enable(false);
  }
  useEffect(
    () => () => {
      socket.current?.close();
      socket.current = null;
      stop();
    },
    [],
  );
  useEffect(() => {
    if (!allowed || closed) stop();
  }, [allowed, closed]);
  function listen(data: ArrayBuffer) {
    const ctx = context.current;
    if (!ctx) return;
    const actor = new Uint8Array(data, 0, 20).join(".");
    const pcm = new Int16Array(data, 20);
    const buffer = ctx.createBuffer(1, pcm.length, 16000);
    buffer.copyToChannel(
      Float32Array.from(pcm, (s) => s / 32768),
      0,
    );
    const player = ctx.createBufferSource();
    player.buffer = buffer;
    player.connect(ctx.destination);
    const time = Math.max(
      schedule.current.get(actor) || 0,
      ctx.currentTime + 0.04,
    );
    if (time > ctx.currentTime + 0.5) return;
    player.start(time);
    schedule.current.set(actor, time + buffer.duration);
  }
  async function listenOnly() {
    if (voice) return stop();
    if (context.current) return;
    const ctx = new AudioContext({ sampleRate: 16000 });
    context.current = ctx;
    try {
      await ctx.resume();
      if (context.current === ctx) enable(true);
    } catch {
      stop();
      warn("Audio playback unavailable.");
    }
  }
  async function speak() {
    if (voice) return stop();
    if (context.current) return;
    warn("");
    try {
      const ctx = new AudioContext({ sampleRate: 16000 });
      context.current = ctx;
      await ctx.resume();
      await ctx.audioWorklet.addModule("/voice.js");
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true },
      });
      if (ctx !== context.current) {
        mic.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = mic;
      const capture = new AudioWorkletNode(ctx, "capture");
      capture.port.onmessage = ({ data }) => {
        const ws = socket.current;
        if (
          canSpeak(latest.current, who) &&
          ws?.readyState === WebSocket.OPEN &&
          ws.bufferedAmount < 16384
        )
          ws.send(data);
      };
      ctx
        .createMediaStreamSource(mic)
        .connect(capture)
        .connect(ctx.destination);
      enable(true);
    } catch {
      stop();
      warn("Microphone unavailable. Check browser permissions.");
    }
  }
  function join() {
    if (socket.current) {
      socket.current.close();
      return;
    }
    warn("");
    status("Connecting");
    const ws = new WebSocket(chatUrl + "/" + room + "/" + who);
    socket.current = ws;
    ws.binaryType = "arraybuffer";
    ws.onclose = () => {
      stop();
      socket.current = null;
      status("Join chat");
    };
    ws.onmessage = async ({ data }) => {
      if (typeof data !== "string") return listen(data);
      const msg = JSON.parse(data);
      if (msg.challenge) {
        try {
          if (
            !msg.challenge.startsWith(
              "Join Moonfall chat for " +
                room +
                " on " +
                (app || "local") +
                " · ",
            )
          )
            throw Error();
          ws.send(
            app
              ? await provider!.request({
                  method: "personal_sign",
                  params: [stringToHex(msg.challenge), who as `0x${string}`],
                })
              : "practice",
          );
        } catch {
          ws.close();
          warn("Chat signature cancelled.");
        }
      } else if (msg.joined) status("Leave chat");
      else if (msg.box) {
        const g = latest.current;
        if (
          !canWhisper(g, who, msg.actor) ||
          (await teammate(g, who)) !== msg.actor
        )
          return;
        const line = await wolfMessage(g, who, msg.actor, undefined, msg.box);
        if (line !== "?" && latest.current.turn === g.turn)
          record((old) => [
            ...old.slice(-30),
            { actor: msg.actor, text: line },
          ]);
      } else if (msg.text) log((previous) => [...previous.slice(-49), msg]);
    };
  }
  return (
    <article id="chat" className="chat">
      <div className="bar">
        <h2>
          {closed
            ? translate(zh, "Post-game discussion")
            : translate(zh, "Village chat")}
        </h2>
        <button onClick={join}>{localMessage(state, zh)}</button>
      </div>
      <p>
        {closed
          ? translate(zh, "Text only · Moderator read-only · ") +
            Math.max(0, discussionEnds(game) - now) +
            "s"
          : moderator
            ? translate(
                zh,
                "Moderator · Read and listen only. Your microphone is disabled.",
              )
            : translate(
                zh,
                "Off-chain · The server relays live text and audio to room members.",
              )}
      </p>
      {error && <p>{error}</p>}
      {state === "Leave chat" && (
        <>
          <div className="messages">
            {lines
              .slice()
              .reverse()
              .map((l, i) => (
                <p key={i}>
                  <b>{name(l.actor)}</b> {l.text}
                </p>
              ))}
          </div>
          {whisper && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!draft.trim()) return;
                const box = await wolfMessage(game, who, mate, draft);
                socket.current?.send("!pack:" + mate + ":" + box);
                record((old) => [
                  ...old.slice(-30),
                  { actor: who, text: draft },
                ]);
                compose("");
              }}
            >
              <h3>
                {translate(zh, "Private wolf chat")} · {name(mate)}
              </h3>
              {privateLines.map((l, i) => (
                <p key={i}>
                  {name(l.actor)} · {l.text}
                </p>
              ))}
              <input
                aria-label={translate(zh, "Wolf message")}
                maxLength={180}
                value={draft}
                onChange={(e) => compose(e.target.value)}
              />
              <button>{translate(zh, "Send privately")}</button>
            </form>
          )}
          {!allowed ? (
            closed ? null : moderator ? (
              <button onClick={listenOnly}>
                {zh
                  ? voice
                    ? "停止聆聽"
                    : "聆聽村莊"
                  : voice
                    ? "Stop listening"
                    : "Listen to village"}
              </button>
            ) : (
              <p>{translate(zh, "Village chat · Listen only")}</p>
            )
          ) : (
            <>
              {lastWords(game).includes(who) && (
                <p>{translate(zh, "Your last words")}</p>
              )}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (text.trim()) {
                    socket.current?.send(text);
                    edit("");
                  }
                }}
              >
                <input
                  aria-label={translate(zh, "Chat message")}
                  placeholder={translate(zh, "Message the village")}
                  maxLength={400}
                  value={text}
                  onChange={(e) => edit(e.target.value)}
                />
                <button disabled={!text.trim()}>{translate(zh, "Send")}</button>
              </form>
              {!closed && (
                <button onClick={speak}>
                  {zh
                    ? voice
                      ? "離開語音 · 麥克風已開啟"
                      : "加入語音"
                    : voice
                      ? "Leave voice · Mic on"
                      : "Join voice"}
                </button>
              )}
            </>
          )}
        </>
      )}
    </article>
  );
}
