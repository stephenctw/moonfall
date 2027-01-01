import { useChinese } from "../../application/frontend/Language";
import { inspect } from "../cartesi/network";
import { funded } from "../../application/readiness";
import { validTerms } from "../../application/economy";
import { StakePreview } from "../../application/frontend/StakePreview";
import { useEffect, useRef, useState } from "react";
import { stringToHex, type Address } from "viem";
import { app, chatUrl, unit } from "../deployment/deployment";
import { provider } from "../wallet/client";
import { validInvite, cleanName, available, nameHelp, avatars } from "./names";
import { usePlayerName } from "./players";
import { Enrollment } from "../sessions/Enrollment";
import { duration } from "./duration";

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
export function NameField({
  value,
  change,
}: {
  value: string;
  change: (s: string) => void;
}) {
  const zh = useChinese();
  return (
    <label>
      {zh ? "顯示名稱" : "Display name"}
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
      challenge,
    ].join(" / ");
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
  onAction: (a: "join" | "leave" | "ready" | "unready") => void;
  onStart: (auto: boolean, password?: string) => void;
}) {
  const zh = useChinese();
  const name = usePlayerName();
  const [now, set] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => set(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const [ready, mark] = useState<{ revision: string; wallets: string[] }>();
  useEffect(() => {
    if (!app || !room.players.includes(who) || room.starting) return;
    let live = true,
      timer: number;
    async function check() {
      try {
        const view = await inspect("", undefined, { wallets: room.players });
        if (live)
          mark({
            revision: room.revision,
            wallets: room.players.filter((p) => funded(view, p, room.stake)),
          });
      } catch {
        if (live) mark(undefined);
      }
      if (live) timer = window.setTimeout(check, 12000);
    }
    void check();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [room.revision, room.id, who, room.starting]);
  const checked = ready?.revision === room.revision ? ready.wallets : undefined;
  const member = room.players.includes(who),
    full = room.players.length === room.capacity,
    host = room.players[0] === who;
  return (
    <>
      <div className="phase">
        <small>
          {zh ? "等候室 ·" : "Waiting room ·"} {room.id}{" "}
          {room.language &&
            " · " + (room.language === "en" ? "English" : "繁體中文")}
        </small>
        <h1>
          {full
            ? room.capacity === 6
              ? zh
                ? "六人已到齊"
                : "Six seats ready"
              : zh
                ? "九人已到齊"
                : "Nine seats ready"
            : zh
              ? "等待其他玩家"
              : "Gather the village"}
        </h1>
      </div>
      <div className="layout play">
        <section className="village">
          <div className="bar">
            <h2>{zh ? "訂位名單" : "Reservations"}</h2>
            <small>
              {room.players.length}/{room.capacity} {zh ? "已入座" : "ready"}
            </small>
          </div>
          <div className="seats">
            {Array.from({ length: room.capacity }, (_, i) => {
              const actor = room.players[i];
              return actor ? (
                <article className="seat" key={actor}>
                  <h3>
                    {room.avatars[actor]} {name(actor)}
                    {actor === who ? (zh ? " · 你" : " · You") : ""}
                  </h3>
                  {room.names[actor] && (
                    <small title={actor}>
                      {actor.slice(0, 6)}…{actor.slice(-4)}
                    </small>
                  )}
                  <p>
                    {i
                      ? zh
                        ? "已訂位"
                        : "Reserved"
                      : zh
                        ? "負責啟動報名"
                        : "Starts registration"}
                  </p>
                  {app && member && (
                    <small>
                      {room.ready.includes(actor)
                        ? zh
                          ? "已確認 · "
                          : "Confirmed · "
                        : ""}
                      {!checked
                        ? zh
                          ? "檢查 L2 餘額中…"
                          : "Checking L2…"
                        : checked.includes(actor)
                          ? zh
                            ? "L2 餘額充足"
                            : "L2 ready"
                          : zh
                            ? "需要入金"
                            : "Needs deposit"}
                    </small>
                  )}
                </article>
              ) : (
                <div key={i} className="vacant">
                  {zh ? "空位" : "Open seat"} {i + 1}
                </div>
              );
            })}
          </div>
        </section>
        <article>
          <small>Off-chain · {duration(Math.max(0, room.expires - now))}</small>
          <h2>
            {room.stake
              ? room.stake + " " + unit + (zh ? " 每席" : " per seat")
              : zh
                ? "免押金"
                : "Free game"}
          </h2>
          <p>
            No deposit locked.{" "}
            {app
              ? "A wallet message verifies reservations without spending gas. "
              : ""}
            Keep this tab connected. The first seat starts registration when all
            seats are ready. Discussion · {room.discussion}s.
          </p>
          {room.stake > 0 && (
            <StakePreview
              capacity={room.capacity}
              stake={room.stake}
              cost={room.fee}
            />
          )}
          {app && member && (
            <p>
              {checked?.length ?? 0}/{room.capacity}{" "}
              {zh
                ? "餘額充足 · 所有人須先在 L2 入金才能報名。"
                : "funded · All wallets need L2 credit before registration."}
            </p>
          )}
          {room.starting ? (
            <p role="status">
              Registration requested. Waiting for the game to appear. If
              cancelled, the room reopens in{" "}
              {duration(Math.max(0, room.starting - now))}.
            </p>
          ) : (
            <>
              {app && member && full && (
                <>
                  <p>
                    {room.ready.length}/{room.capacity}{" "}
                    {zh
                      ? "已確認 · 請核對名單和押金。若有玩家異動，須重新確認。"
                      : "confirmed · Check all seats and terms. Any roster change resets confirmations."}
                  </p>
                  <button
                    disabled={
                      busy ||
                      (!room.ready.includes(who) && !checked?.includes(who))
                    }
                    onClick={() =>
                      onAction(room.ready.includes(who) ? "unready" : "ready")
                    }
                  >
                    {room.ready.includes(who)
                      ? zh
                        ? "取消準備"
                        : "Undo readiness"
                      : zh
                        ? "我準備好了"
                        : "I’m ready"}
                  </button>
                </>
              )}
              {member && full && host && (
                <Enrollment
                  key={room.id + "/" + who}
                  room={room.id}
                  who={who}
                  capacity={room.capacity}
                  stake={room.stake}
                  disabled={
                    busy ||
                    disabled ||
                    (!!app &&
                      (checked?.length !== room.capacity ||
                        room.ready.length !== room.capacity))
                  }
                  submit={onStart}
                >
                  {zh ? "開始報名" : "Start registration"}
                </Enrollment>
              )}
              {member ? (
                <button
                  disabled={busy}
                  className="quiet"
                  onClick={() => onAction("leave")}
                >
                  {zh ? "離開房間" : "Leave room"}
                </button>
              ) : (
                !full &&
                (room.invited?.length && !room.invited.includes(who) ? (
                  <p>Only invited wallets can reserve here.</p>
                ) : (
                  <>
                    {nameField}
                    <button
                      disabled={busy || !who}
                      onClick={() => onAction("join")}
                    >
                      {zh ? "加入房間" : "Join room"}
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
