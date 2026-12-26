import { app, chatUrl } from "../deployment/deployment";
import { useEffect, useRef, useState } from "react";
import { stringToHex } from "viem";
import { provider } from "../wallet/client";
import { usePlayerName } from "./players";

type Line = { actor: string; text: string };

export function Chat({ room, who }: { room: string; who: string }) {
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
        if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 16384)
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
      else if (msg.text) log((previous) => [...previous.slice(-49), msg]);
    };
  }
  return (
    <article className="chat">
      <div className="bar">
        <h2>Village chat</h2>
        <button onClick={join}>{state}</button>
      </div>
      <p>
        Off-chain · This local server relays live text and audio. Everyone in
        the room can join.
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
              aria-label="Chat message"
              placeholder="Message the village"
              maxLength={400}
              value={text}
              onChange={(e) => edit(e.target.value)}
            />
            <button disabled={!text.trim()}>Send</button>
          </form>
          <button onClick={speak}>
            {voice ? "Leave voice · Mic on" : "Join voice"}
          </button>
        </>
      )}
    </article>
  );
}
