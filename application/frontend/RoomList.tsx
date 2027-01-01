import { translate } from "./messages";
import { useChinese } from "./Language";
import { Icon } from "./Village";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { inspect } from "../../infrastructure/cartesi/network";

import { duration, urgency } from "./Deadline";
import type { PageProps } from "./App";
export function RoomList(props: PageProps) {
  const {
    setGame,
    who,
    open,
    released,
    lobby,
    busy,
    page,
    turnPage,
    mine,
    show,
    now,
    run,
  } = props.connection;
  const {
    language,
    prefer,
    searchTerm,
    filterRooms,
    sizeFilter,
    filterSize,
    depositFilter,
    filterDeposit,
    lookup,
    search,
    games,
    availableRooms,
  } = props.rooms;
  const zh = useChinese();
  return (
    <>
      {" "}
      <section>
        {released && (
          <p role="status">Practice credits released · {released} cleared</p>
        )}
        {app && (
          <details>
            <summary>{translate(zh, "Review a settled match")}</summary>
            <label>
              Room ID
              <input
                value={lookup}
                onChange={(e) => search(e.target.value.trim().toLowerCase())}
              />
            </label>
            <button
              disabled={busy || !/^[a-z0-9-]{1,32}$/.test(lookup)}
              onClick={() =>
                run(async () => {
                  const archived = await inspect(lookup);
                  if (!archived?.replay) throw Error("No settled match found");
                  setGame(archived);
                  open(lookup);
                })
              }
            >
              {translate(zh, "Load replay")}
            </button>
          </details>
        )}
        <div className="bar">
          <h2>
            <Icon id="people" /> {translate(zh, "Game rooms")}
          </h2>
          <button
            className="quiet"
            aria-pressed={mine}
            onClick={() => {
              show(!mine);
              turnPage(0);
            }}
          >
            {mine ? translate(zh, "Show all") : translate(zh, "My games")}
          </button>
        </div>
        <div className="room-filters">
          <label>
            {translate(zh, "Search this page")}
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => filterRooms(e.target.value)}
            />
          </label>
          <label>
            {translate(zh, "Game mode")}
            <select
              value={sizeFilter}
              onChange={(e) => filterSize(+e.target.value)}
            >
              <option value="0">{translate(zh, "All")}</option>
              <option value="6">Classic</option>
              <option value="9">Pack</option>
            </select>
          </label>
          <label>
            {translate(zh, "Stake filter")}
            <select
              value={depositFilter}
              onChange={(e) => filterDeposit(e.target.value)}
            >
              <option value="">{translate(zh, "All")}</option>
              <option value="free">{translate(zh, "Free")}</option>
              <option value="paid">{translate(zh, "Staked")}</option>
            </select>
          </label>
          <label>
            {translate(zh, "Room and matchmaking language")}
            <select value={language} onChange={(e) => prefer(e.target.value)}>
              <option value="">{translate(zh, "Any")}</option>
              <option value="en">English</option>
              <option value="zh-Hant">繁體中文</option>
            </select>
          </label>
        </div>
        {lobby && lobby.total > lobby.pageSize && (
          <div className="bar">
            <button
              className="back"
              disabled={!page}
              onClick={() => turnPage(page - 1)}
            >
              Previous
            </button>
            Page {page + 1} of {Math.ceil(lobby.total / lobby.pageSize)}
            <button
              className="back"
              disabled={(page + 1) * lobby.pageSize >= lobby.total}
              onClick={() => turnPage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
        {availableRooms.map((r) => (
          <button key={r.id} className="room" onClick={() => open(r.id)}>
            <div>
              {r.id}
              {r.invited?.length ? translate(zh, " · Invite only") : ""}
              {r.language &&
                (r.language === "en" ? " · English" : " · 繁體中文")}
              {r.created &&
                r.players.length >= 3 &&
                r.players.length < r.capacity &&
                now > r.created && (
                  <p>
                    {translate(zh, "At this join rate, about ")}
                    {duration(
                      Math.ceil(
                        ((now - r.created) * (r.capacity - r.players.length)) /
                          (r.players.length - 1),
                      ),
                    )}
                  </p>
                )}
              <p>
                {r.players.length}/{r.capacity} ready ·{" "}
                {r.stake ? r.stake + " " + unit : "Free"}
              </p>
            </div>
            <small>
              {r.starting
                ? "Starting"
                : r.players.length === r.capacity
                  ? "Ready"
                  : "Waiting"}{" "}
              →
            </small>
          </button>
        ))}
        {!games.length && !availableRooms.length && (
          <article className="empty">
            <Icon id="fire" />
            <h3>
              {searchTerm || sizeFilter || depositFilter || language
                ? translate(zh, "No matching rooms")
                : mine
                  ? translate(zh, "No games of yours here")
                  : translate(zh, "No rooms yet")}
            </h3>
            <p>
              {mine
                ? "Show all rooms to find a seat."
                : "Start a game to gather your village."}
            </p>
          </article>
        )}
        {games.map((r) => (
          <button
            key={r.id}
            className={"room " + urgency(r, who, now)}
            onClick={() => open(r.id)}
          >
            <div>
              {r.id}
              <p>
                {r.players.length}/{r.capacity} ·{" "}
                {r.stake ? r.stake + " " + unit : "Free"}{" "}
                {r.challenges ? "· Challenged" : ""}
                {r.deadline > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    {r.deadline <= now ? (
                      "Expired"
                    ) : (
                      <span className="room-time">
                        {r.pending.includes(who) ? "Your turn" : "Closes in"} ·{" "}
                        {duration(r.deadline - now)}
                      </span>
                    )}
                  </>
                )}
              </p>
            </div>
            <div className="occupancy">
              <div aria-hidden="true">
                {Array.from({ length: r.capacity }, (_, i) => (
                  <i key={i} className={i < r.players.length ? "filled" : ""} />
                ))}
              </div>
              <small>{r.status || r.phase} →</small>
            </div>
          </button>
        ))}
      </section>
    </>
  );
}
