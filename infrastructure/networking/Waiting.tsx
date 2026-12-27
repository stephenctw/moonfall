import { useEffect, useRef, useState } from "react";
import { stringToHex, type Address } from "viem";
import { app, chatUrl, unit } from "../deployment/deployment";
import { provider } from "../wallet/client";
import { validInvite, cleanName, available, nameHelp, avatars } from "./names";
import { usePlayerName } from "./players";
import { Enrollment } from "../sessions/Enrollment";
import { duration } from "./duration";

export type WaitingRoom = {
  capacity: number;
  discussion: number;
  invited?: string[];
  avatars: Record<string, string>;
  id: string;
  stake: number;
  fee: number;
  revision: string;
  players: string[];
  names: Record<string, string>;
  expires: number;
  starting: number;
};
type Action = "create" | "join" | "leave" | "begin";
type Terms = Pick<
  WaitingRoom,
  "id" | "stake" | "fee" | "revision" | "capacity" | "discussion" | "invited"
>;

type Roster = Record<string, string>;
const storageKey = "moonfall-names/" + (app?.toLowerCase() || "practice");
function loadRosters(): Map<string, Roster> {
  try {
    return new Map(JSON.parse(sessionStorage.getItem(storageKey) || "[]"));
  } catch {
    return new Map();
  }
}
export function NameField({
  value,
  change,
}: {
  value: string;
  change: (s: string) => void;
}) {
  return (
    <label>
      Display name
      <input
        maxLength={20}
        autoComplete="nickname"
        placeholder="Your name in this room"
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
export function useWaiting(who: string) {
  const rosters = useRef<Map<string, Roster> | null>(null);
  if (!rosters.current) rosters.current = loadRosters();
  const account = useRef(who);
  account.current = who;

  const [rooms, list] = useState<WaitingRoom[]>([]);
  const [online, status] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const nonce = useRef("");
  const pending = useRef<{
    resolve: () => void;
    reject: (e: Error) => void;
  } | null>(null);
  useEffect(() => {
    if (!chatUrl) return;
    let stopped = false,
      timer: number;
    function connect() {
      const ws = new WebSocket(chatUrl.replace(/\/+$/, "") + "/waiting");
      socket.current = ws;
      ws.onmessage = (event) => {
        if (stopped) return;
        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          return ws.close();
        }
        if (
          !Array.isArray(data.rooms) ||
          !data.rooms.every(
            (r: WaitingRoom) =>
              r &&
              typeof r.id === "string" &&
              /^[a-z0-9-]{1,32}$/.test(r.id) &&
              Array.isArray(r.players) &&
              r.players.length > 0 &&
              validInvite(r.invited, r.capacity) &&
              [6, 9].includes(r.capacity) &&
              [0, 15, 30, 60].includes(r.discussion) &&
              (r.capacity === 6 || !r.stake) &&
              r.avatars &&
              r.players.every((p) => avatars.includes(r.avatars[p])) &&
              r.players.length <= r.capacity &&
              new Set(r.players).size === r.players.length &&
              r.players.every(
                (p) => typeof p === "string" && /^0x[0-9a-f]{40}$/.test(p),
              ) &&
              r.names &&
              typeof r.names === "object" &&
              Object.entries(r.names).every(
                ([p, n]) => r.players.includes(p) && !!n && cleanName(n) === n,
              ) &&
              Number.isSafeInteger(r.stake) &&
              Number.isSafeInteger(r.fee) &&
              Number.isSafeInteger(r.starting) &&
              Number.isSafeInteger(r.expires) &&
              ((r.stake === 0 && r.fee === 0) ||
                (r.stake >= 2500 &&
                  r.stake <= 20000 &&
                  r.stake % 100 === 0 &&
                  r.fee > 0 &&
                  r.fee * 25 <= r.stake)),
          )
        )
          return ws.close();
        for (const room of data.rooms as WaitingRoom[]) {
          if (!room.starting || !room.players.includes(account.current))
            continue;
          const cache = rosters.current!;
          cache.delete(room.id);
          cache.set(room.id, room.names);
          if (cache.size > 20) cache.delete(cache.keys().next().value!);
          try {
            sessionStorage.setItem(storageKey, JSON.stringify([...cache]));
          } catch {
            /* Storage optional. */
          }
        }
        list(data.rooms);
        if (data.nonce) {
          nonce.current = data.nonce;
          status(true);
          if (data.error) pending.current?.reject(Error(data.error));
          else pending.current?.resolve();
          pending.current = null;
        }
      };
      ws.onclose = () => {
        if (stopped) return;
        status(false);
        nonce.current = "";
        pending.current?.reject(Error("Waiting room disconnected."));
        pending.current = null;
        timer = window.setTimeout(connect, 2500);
      };
    }
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket.current?.close();
    };
  }, []);
  async function reserve(
    action: Action,
    who: string,
    { id, stake, fee, revision, capacity, discussion, invited = [] }: Terms,
    rawName = "",
    avatar = "",
  ) {
    if (!who) throw Error("Connect MetaMask first");
    if (!/^[a-z0-9-]{1,32}$/.test(id))
      throw Error("Use 1–32 letters, numbers or hyphens");
    const ws = socket.current,
      challenge = nonce.current;
    if (!ws || !challenge || pending.current)
      throw Error("Waiting room unavailable");
    if (![revision, challenge].every((v) => /^(new|[a-f0-9-]{36})$/.test(v)))
      throw Error("Invalid lobby request");
    const nickname = cleanName(rawName);
    if (
      (action === "create" || action === "join") &&
      (app || rawName) &&
      !nickname
    )
      throw Error(nameHelp);
    if (
      action === "join" &&
      nickname &&
      !available(
        nickname,
        Object.values(rooms.find((r) => r.id === id)?.names ?? {}),
      )
    )
      throw Error("That name is already taken in this room.");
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
      challenge,
    ].join(" / ");
    const signature =
      app && (action === "join" || action === "create")
        ? await provider!.request({
            method: "personal_sign",
            params: [stringToHex(message), who as Address],
          })
        : "practice";
    if (
      ws.readyState !== WebSocket.OPEN ||
      ws !== socket.current ||
      nonce.current !== challenge
    )
      throw Error("Connection changed. Retry.");
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => ws.close(), 10000);
      pending.current = {
        resolve: () => {
          clearTimeout(timeout);
          resolve();
        },
        reject: (e) => {
          clearTimeout(timeout);
          reject(e);
        },
      };
      ws.send(
        JSON.stringify({
          action,
          who,
          id,
          stake,
          fee,
          revision,
          nickname,
          capacity,
          discussion,
          avatar,
          invited,
          signature,
        }),
      );
    });
  }
  return { rooms, online, reserve, rosters: rosters.current };
}

export function Waiting({
  room,
  who,
  busy,
  disabled,
  nameField,
  onAction,
  onStart,
}: {
  room: WaitingRoom;
  who: string;
  busy: boolean;
  disabled: boolean;
  nameField: React.ReactNode;
  onAction: (a: "join" | "leave") => void;
  onStart: (auto: boolean, password?: string) => void;
}) {
  const name = usePlayerName();
  const [now, set] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => set(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const member = room.players.includes(who),
    full = room.players.length === room.capacity,
    host = room.players[0] === who;
  return (
    <>
      <div className="phase">
        <small>Waiting room · {room.id}</small>
        <h1>
          {full
            ? room.capacity === 6
              ? "Six seats ready"
              : "Nine seats ready"
            : "Gather the village"}
        </h1>
      </div>
      <div className="layout play">
        <section className="village">
          <div className="bar">
            <h2>Reservations</h2>
            <small>
              {room.players.length}/{room.capacity} ready
            </small>
          </div>
          <div className="seats">
            {Array.from({ length: room.capacity }, (_, i) => {
              const actor = room.players[i];
              return actor ? (
                <article className="seat" key={actor}>
                  <h3>
                    {room.avatars[actor]} {name(actor)}
                    {actor === who ? " · You" : ""}
                  </h3>
                  {room.names[actor] && (
                    <small title={actor}>
                      {actor.slice(0, 6)}…{actor.slice(-4)}
                    </small>
                  )}
                  <p>{i ? "Ready" : "Starts registration"}</p>
                </article>
              ) : (
                <div key={i} className="vacant">
                  Open seat {i + 1}
                </div>
              );
            })}
          </div>
        </section>
        <article>
          <small>Off-chain · {duration(Math.max(0, room.expires - now))}</small>
          <h2>
            {room.stake ? room.stake + " " + unit + " per seat" : "Free game"}
          </h2>
          <p>
            No deposit locked.{" "}
            {app
              ? "A wallet message verifies reservations without spending gas. "
              : ""}
            Keep this tab connected. The first seat starts registration when all
            seats are ready. Discussion · {room.discussion}s.
          </p>
          {room.starting ? (
            <p role="status">
              Registration requested. Waiting for the game to appear. If
              cancelled, the room reopens in{" "}
              {duration(Math.max(0, room.starting - now))}.
            </p>
          ) : (
            <>
              {member && full && host && (
                <Enrollment
                  stake={room.stake}
                  disabled={busy || disabled}
                  submit={onStart}
                >
                  Start registration
                </Enrollment>
              )}
              {member ? (
                <button
                  disabled={busy}
                  className="quiet"
                  onClick={() => onAction("leave")}
                >
                  Leave room
                </button>
              ) : (
                !full &&
                (room.invited?.length && !room.invited.includes(who) ? (
                  <p>Rematch · Only invited wallets can reserve here.</p>
                ) : (
                  <>
                    {nameField}
                    <button
                      disabled={busy || !who}
                      onClick={() => onAction("join")}
                    >
                      Join room
                    </button>
                  </>
                ))
              )}
              {disabled && (
                <p>
                  Review your balance, current gas margin and node sync before
                  registering.
                </p>
              )}
            </>
          )}
        </article>
      </div>
    </>
  );
}
