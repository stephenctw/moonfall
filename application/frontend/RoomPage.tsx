import { translate } from "./messages";
import { useChinese } from "./Language";
import { eligible } from "../readiness";
import { Guide } from "./Guide";
import { Invite } from "./Social";
import { app } from "../../infrastructure/deployment/deployment";
import { name, PlayerNames } from "../../infrastructure/networking/players";
import { Waiting } from "./lobby/Waiting";

import { Table } from "./Game";
import { duration } from "./Deadline";
import type { PageProps } from "./App";
export function RoomPage(props: PageProps) {
  const { who, choose, id, open, g, warn, busy, watch, now, run, pending } =
    props.connection;
  const {
    alias,
    avatar,
    waiting,
    settings,
    profile,
    reserved,
    changed,
    unsafe,
    nameField,
    reserveRoom,
    next,
  } = props.rooms;
  const { play } = props;
  const { registration } = props.rooms.settings;
  const zh = useChinese();
  return (
    <>
      {" "}
      <>
        <div className="room-nav">
          <button
            className="back"
            onClick={() => {
              open("");
              warn("");
            }}
          >
            {translate(zh, "← All rooms")}
          </button>
          {pending && pending.id !== id && (
            <button className="next" onClick={() => open(pending.id)}>
              Your turn in {pending.id} · {duration(pending.deadline - now)} →
            </button>
          )}
          {!app && next && next !== who && (
            <button
              className="next"
              disabled={busy}
              onClick={() => {
                choose(next);
                warn("");
              }}
            >
              Switch to {name(next)} →
            </button>
          )}
          <Guide pack={(g?.capacity ?? reserved?.capacity) === 9} />
        </div>
        <Invite key={id} id={id} />
        {app && g?.id === id && g.moderator && g.phase !== "closed" && (
          <p>
            Moderator ·{" "}
            {!waiting.live
              ? "Checking relay…"
              : waiting.live.present.includes(g.moderator)
                ? "Connected"
                : "No recent heartbeat"}{" "}
            ·{" "}
            {g.pending.includes(g.moderator)
              ? "Action due"
              : "Waiting for players"}
            {!watch &&
              who === g.moderator &&
              waiting.live &&
              !waiting.live.present.includes(who) && (
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      waiting.reserve("online", who, {
                        ...g,
                        revision: "new",
                      }),
                    )
                  }
                >
                  Confirm presence with wallet
                </button>
              )}
          </p>
        )}
        {app &&
          !watch &&
          g?.id === id &&
          g.phase === "closed" &&
          Object.keys(g.keys).length === g.capacity &&
          g.keys[who] && (
            <details>
              <summary>Rematch with friends</summary>
              <p>
                Vote off-chain for 30 minutes. Voting does not lock tokens.
                Creating a rematch invites the same wallets. Everyone registers
                again and roles are redrawn.
              </p>
              <p>
                {
                  Object.keys(g.keys).filter(
                    (p) => waiting.live?.votes[p] === "yes",
                  ).length
                }
                /{g.capacity} want another game ·{" "}
                {
                  Object.keys(g.keys).filter(
                    (p) => waiting.live?.votes[p] === "no",
                  ).length
                }{" "}
                finished · Your vote {waiting.live?.votes[who] ?? "pending"}
              </p>
              <div className="bar">
                {(["again", "done"] as const).map((action) => (
                  <button
                    key={action}
                    disabled={busy || !waiting.online}
                    onClick={() =>
                      run(() =>
                        waiting.reserve(action, who, {
                          ...g,
                          revision: "new",
                          invited: Object.keys(g.keys),
                        }),
                      )
                    }
                  >
                    {action === "again" ? "Play again" : "Done for now"}
                  </button>
                ))}
              </div>
              {nameField}
              <button
                disabled={busy || !waiting.online}
                onClick={() =>
                  run(async () => {
                    const next = "again-" + crypto.randomUUID().slice(0, 20);
                    await waiting.reserve(
                      "create",
                      who,
                      {
                        id: next,
                        stake: g.stake,
                        fee: g.fee,
                        capacity: g.capacity,
                        discussion: g.discussion,
                        invited: Object.keys(g.keys),
                        revision: "new",
                      },
                      alias,
                      avatar,
                    );
                    open(next);
                  })
                }
              >
                Create rematch
              </button>
            </details>
          )}
        {changed && (
          <aside role="alert">
            Registration blocked. This roster, stake, fee or discussion time
            differs from your confirmed reservation.
          </aside>
        )}
        <PlayerNames.Provider
          value={
            reserved?.names ?? profile?.names ?? waiting.rosters.get(id) ?? {}
          }
        >
          {g?.id === id ? (
            <Table
              rate={settings.rate}
              key={id + who}
              blocked={
                changed ||
                !eligible(g.roster, who) ||
                unsafe(g.stake, g.capacity)
              }

              avatars={reserved?.avatars ?? profile?.avatars}
              watch={watch}
              {...{
                g,
                who: watch ? "" : who,
                play,
                busy,
                now,
                reserve: registration.reserveFor(g.capacity),
              }}
            />
          ) : reserved ? (
            <Waiting
              key={id + who}
              room={reserved}
              nameField={nameField}
              who={watch ? "" : who}
              busy={busy || !waiting.online}
              disabled={unsafe(reserved.stake, reserved.capacity) || !who}
              onAction={reserveRoom}
              onStart={(opt, password) =>
                play("create", undefined, opt, password, reserved)
              }
            />
          ) : (
            <p>
              Checking for registration… If the waiting room expired or
              disconnected, return to All rooms.
            </p>
          )}
        </PlayerNames.Provider>
      </>
    </>
  );
}
