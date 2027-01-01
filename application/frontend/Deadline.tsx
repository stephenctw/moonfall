import { translate } from "./messages";
import { useChinese } from "./Language";
import { type Game, type Room } from "./model";

import { duration } from "../../infrastructure/networking/duration";
export { duration };
type TimedRoom = Pick<Room, "deadline" | "pending" | "vote_opens">;

export function urgency(room: TimedRoom, who: string, now: number) {
  const left = room.deadline - now;
  if (now < room.vote_opens || left <= 0 || !room.pending.includes(who))
    return "";
  if (left <= 10) return "critical";
  if (left <= 30) return "urgent";
  if (left <= 60) return "warning";
  return "active";
}

export function Deadline({
  g,
  who,
  now,
}: {
  g: Game;
  who: string;
  now: number;
}) {
  const remaining = g.deadline - now;
  const zh = useChinese();
  const level = urgency(g, who, now);
  const grace = now >= g.due && remaining > 0;
  const label =
    remaining <= 0
      ? translate(zh, "Time up")
      : g.phase === "lobby"
        ? translate(zh, "Lobby closes")
        : level
          ? translate(zh, "Your turn")
          : translate(zh, "Turn ends");
  const notice =
    level === "critical"
      ? translate(zh, "Final seconds")
      : grace
        ? translate(zh, "Grace period")
        : level === "urgent"
          ? translate(zh, "Act now")
          : level === "warning"
            ? translate(zh, "One minute or less")
            : "";
  // The deadline includes grace. A submission in the same turn never resets the ring.
  const start = g.history.reduce(
    (last, e) => (e.turn < g.turn ? e.time : last),
    g.history[0].time,
  );
  const fraction = Math.max(
    0,
    Math.min(1, remaining / Math.max(1, g.deadline - start)),
  );
  const end = new Date(g.deadline * 1000);
  return (
    <div className={`deadline ${level}`}>
      <div className="timer-face">
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="20" opacity=".16" />
          <circle
            className="timer-arc"
            cx="24"
            cy="24"
            r="20"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 * (1 - fraction)}
          />
          <path d="M24 12v12l7 4" />
        </svg>
        <div>
          <div className="timer-label" role="status">
            {label}
            {notice && " · " + notice}
          </div>
          <span
            className="digits"
            role="timer"
            aria-label="Time left until deadline"
          >
            {duration(remaining)}
          </span>
        </div>
      </div>
      <div className="timer-details">
        <time dateTime={end.toISOString()}>
          {translate(zh, "Deadline ·")} {end.toLocaleTimeString()}
        </time>
        {g.round_deadline > 0 && g.phase !== "check" && (
          <span>
            {translate(zh, "Round ·")} {duration(g.round_deadline - now)}
          </span>
        )}
      </div>
      {level && (
        <a href="#turn-controls" className="turn-link">
          {translate(zh, "Your action ↓")}
        </a>
      )}
    </div>
  );
}
