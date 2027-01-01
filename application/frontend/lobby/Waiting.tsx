import { translate } from "../messages";
import { useChinese } from "../Language";
import { inspect } from "../../../infrastructure/cartesi/network";
import { funded } from "../../readiness";
import { StakePreview } from "../StakePreview";
import { useEffect, useState } from "react";
import { app, unit } from "../../../infrastructure/deployment/deployment";
import { usePlayerName } from "../../../infrastructure/networking/players";
import { Enrollment } from "../wallet/Enrollment";
import { duration } from "../../../infrastructure/networking/duration";

import type { WaitingRoom } from "../../../infrastructure/networking/useWaiting";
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
      {translate(zh, "Display name")}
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
          {translate(zh, "Waiting room ·")} {room.id}{" "}
          {room.language &&
            " · " + (room.language === "en" ? "English" : "繁體中文")}
        </small>
        <h1>
          {full
            ? room.capacity === 6
              ? translate(zh, "Six seats ready")
              : translate(zh, "Nine seats ready")
            : translate(zh, "Gather the village")}
        </h1>
      </div>
      <div className="layout play">
        <section className="village">
          <div className="bar">
            <h2>{translate(zh, "Reservations")}</h2>
            <small>
              {room.players.length}/{room.capacity} {translate(zh, "ready")}
            </small>
          </div>
          <div className="seats">
            {Array.from({ length: room.capacity }, (_, i) => {
              const actor = room.players[i];
              return actor ? (
                <article className="seat" key={actor}>
                  <h3>
                    {room.avatars[actor]} {name(actor)}
                    {actor === who ? translate(zh, " · You") : ""}
                  </h3>
                  {room.names[actor] && (
                    <small title={actor}>
                      {actor.slice(0, 6)}…{actor.slice(-4)}
                    </small>
                  )}
                  <p>
                    {i
                      ? translate(zh, "Reserved")
                      : translate(zh, "Starts registration")}
                  </p>
                  {app && member && (
                    <small>
                      {room.ready.includes(actor)
                        ? translate(zh, "Confirmed · ")
                        : ""}
                      {!checked
                        ? translate(zh, "Checking L2…")
                        : checked.includes(actor)
                          ? translate(zh, "L2 ready")
                          : translate(zh, "Needs deposit")}
                    </small>
                  )}
                </article>
              ) : (
                <div key={i} className="vacant">
                  {translate(zh, "Open seat")} {i + 1}
                </div>
              );
            })}
          </div>
        </section>
        <article>
          <small>Off-chain · {duration(Math.max(0, room.expires - now))}</small>
          <h2>
            {room.stake
              ? room.stake + " " + unit + translate(zh, " per seat")
              : translate(zh, "Free game")}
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
              {translate(
                zh,
                "funded · All wallets need L2 credit before registration.",
              )}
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
                    {translate(
                      zh,
                      "confirmed · Check all seats and terms. Any roster change resets confirmations.",
                    )}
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
                      ? translate(zh, "Undo readiness")
                      : translate(zh, "I’m ready")}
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
                  {translate(zh, "Start registration")}
                </Enrollment>
              )}
              {member ? (
                <button
                  disabled={busy}
                  className="quiet"
                  onClick={() => onAction("leave")}
                >
                  {translate(zh, "Leave room")}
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
                      {translate(zh, "Join room")}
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
