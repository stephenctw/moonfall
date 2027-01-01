import { reservationMessage } from "./reservation";
import { validTerms } from "../../application/economy";
import { useEffect, useRef, useState } from "react";
import { stringToHex, type Address } from "viem";
import { app, chatUrl } from "../deployment/deployment";
import { provider } from "../wallet/client";
import { validInvite, cleanName, available, nameHelp, avatars } from "./names";

export type WaitingRoom = {
  language?: string;
  created?: number;
  capacity: number;
  discussion: number;
  invited?: string[];
  avatars: Record<string, string>;
  id: string;
  stake: number;
  fee: number;
  revision: string;
  ready: string[];
  players: string[];
  names: Record<string, string>;
  expires: number;
  starting: number;
};
type Action =
  | "create"
  | "join"
  | "leave"
  | "begin"
  | "ready"
  | "unready"
  | "online"
  | "again"
  | "done";
type Terms = Pick<
  WaitingRoom,
  | "id"
  | "stake"
  | "fee"
  | "revision"
  | "capacity"
  | "discussion"
  | "invited"
  | "language"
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
export function useWaiting(who: string, activeRoom = "") {
  const [live, notice] = useState<{
    pulse: string;
    present: string[];
    votes: Record<string, string>;
  }>();
  const rosters = useRef<Map<string, Roster> | null>(null);
  if (!rosters.current) rosters.current = loadRosters();
  const termsKey = storageKey + "/reservations";
  const [terms] = useState(() => {
    try {
      return new Map<string, WaitingRoom>(
        JSON.parse(sessionStorage.getItem(termsKey) || "[]"),
      );
    } catch {
      return new Map<string, WaitingRoom>();
    }
  });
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
          if (
            typeof data.pulse === "string" &&
            Array.isArray(data.present) &&
            data.votes
          ) {
            notice(data);
            return;
          }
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
              Array.isArray(r.ready) &&
              ["", "en", "zh-Hant"].includes(r.language ?? "") &&
              r.players.length > 0 &&
              validInvite(r.invited, r.capacity) &&
              [6, 9].includes(r.capacity) &&
              [0, 15, 30, 60].includes(r.discussion) &&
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
              Number.isSafeInteger(r.starting) &&
              Number.isSafeInteger(r.expires) &&
              validTerms(r.capacity, r.stake, r.fee),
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
    {
      id,
      stake,
      fee,
      revision,
      capacity,
      discussion,
      language = "",
      invited = [],
    }: Terms,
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
    const message = reservationMessage({
      app,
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
      invited,
      language,
      nonce: challenge,
    });
    const signature =
      app && !["leave", "begin", "ready", "unready"].includes(action)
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
    const confirmed =
      action === "ready"
        ? rooms.find((r) => r.id === id && r.revision === revision)
        : undefined;
    if (action === "ready" && !confirmed)
      throw Error("Roster changed. Check it again.");
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => ws.close(), 10000);
      pending.current = {
        resolve: () => {
          clearTimeout(timeout);
          if (
            app &&
            (confirmed || action === "unready" || action === "leave")
          ) {
            // Keep the exact snapshot the player accepted, never a later relay broadcast.
            const key = id + "/" + who;
            terms.delete(key);
            if (confirmed) terms.set(key, confirmed);
            if (terms.size > 100) terms.delete(terms.keys().next().value!);
            try {
              sessionStorage.setItem(termsKey, JSON.stringify([...terms]));
            } catch {
              /* memory only */
            }
          }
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
          language,
          signature,
        }),
      );
    });
  }
  useEffect(() => {
    if (!online || !activeRoom || !app) return;
    const pulse = () => {
      const ws = socket.current;
      if (ws?.readyState === WebSocket.OPEN && !pending.current)
        ws.send(JSON.stringify({ action: "pulse", id: activeRoom, who }));
    };
    pulse();
    const timer = setInterval(pulse, 8000);
    return () => clearInterval(timer);
  }, [online, activeRoom, who]);
  return {
    rooms,
    online,
    reserve,
    terms,
    rosters: rosters.current,
    live: online && live?.pulse === activeRoom ? live : undefined,
  };
}
