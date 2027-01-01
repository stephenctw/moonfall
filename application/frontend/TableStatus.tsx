import { translate } from "./messages";
import { useChinese, phasesZh } from "./Language";
import { speaker } from "../../infrastructure/networking/speech.mjs";
import { Icon } from "./Village";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { Deadline } from "./Deadline";
import { type Game } from "./model";
import { usePlayerName } from "../../infrastructure/networking/players";

const titles: Record<string, string> = {
  lobby: "Register your seat",
  draw: "Draw the moderator",
  deal: "Deal the roles",
  confirm: "Check your role",
  night: "Night falls",
  resolve: "Resolve night orders",
  vote: "Village vote",
  check: "Check for victory",
  audit: "Verify the match",
  closed: "Match archive",
};
export function TableStatus({
  g,
  who,
  watch,
  now,
  blocked,
}: {
  g: Game;
  who: string;
  watch: boolean;
  now: number;
  blocked: boolean;
}) {
  const name = usePlayerName(),
    zh = useChinese(),
    member = !!g.keys[who],
    closed = g.phase === "closed";
  const floor = speaker(g);
  const inGrace = now >= g.due && now < g.deadline;
  return (
    <>
      {" "}
      {!closed && (
        <nav className="table-nav" aria-label="Table shortcuts">
          <a href="#village">{translate(zh, "Village")}</a>
          <a href="#turn-controls">
            {member ? translate(zh, "My turn") : translate(zh, "Table")}
          </a>
          {member && <a href="#chat">{translate(zh, "Chat")}</a>}
          <a href="#match-history">{translate(zh, "Replay")}</a>
        </nav>
      )}
      {watch && !closed && (
        <section className="journey">
          <h2>{translate(zh, "Live spectator view")}</h2>
          <p>
            {g.alive.length} {translate(zh, "alive")} ·{" "}
            {Object.keys(g.votes).length} {translate(zh, "public votes")} ·{" "}
            {translate(zh, "Round")} {g.round}
          </p>
          {g.phase === "vote" &&
            Object.entries(g.votes).map(([p, v]) => (
              <div key={p}>
                {name(p)} → {name(v)}
              </div>
            ))}
          <p aria-live="polite">
            {g.history
              .filter(
                (e) =>
                  e.action === "kill" || e.action === "vote" || e.eliminated,
              )
              .slice(-4)
              .map((e) =>
                e.eliminated
                  ? translate(zh, "Eliminated · ") + name(e.eliminated)
                  : e.action === "vote"
                    ? name(e.actor) +
                      translate(zh, " voted for ") +
                      name(String(e.value))
                    : translate(zh, "Moderator delivered a report"),
              )
              .join(" • ")}
          </p>
          {!!g.fallen.length && <p>Fallen · {g.fallen.map(name).join(", ")}</p>}
        </section>
      )}
      {g.phase === "vote" && g.vote_opens > now && (
        <p className="journey" role="status">
          {floor ? (
            <>
              {floor.actor === who
                ? "Your speaking turn"
                : name(floor.actor) + " has the floor"}{" "}
              · {Math.max(0, floor.until - Math.floor(Date.now() / 1000))}s ·
              Next up {floor.next ? name(floor.next) : "open discussion"}
            </>
          ) : (
            "Open discussion · All living players may speak"
          )}
        </p>
      )}
      <div className={"phase " + g.phase}>
        <small>
          <Icon id={g.phase === "vote" ? "sun" : "moon"} /> {g.id} / Round{" "}
          {g.round} / Turn {g.turn}
        </small>
        <h1>
          {g.stage === "ballot" && ["night", "resolve"].includes(g.phase)
            ? "Ballot response · " + name(g.victim) + " voted out"
            : (zh ? phasesZh : titles)[g.phase]}
        </h1>
      </div>
      {g.phase === "audit" && g.interruption.missing && (
        <p>
          {zh ? (
            "遊戲中斷，主持人須公開驗證證據，否則押金將被沒收。"
          ) : (
            <>
              Play stopped during {g.interruption.missing}. The moderator must
              publish the evidence for review before settlement or forfeit the
              bond.
            </>
          )}
        </p>
      )}
      {!g.moderator && !closed && (
        <p>
          {g.phase === "lobby"
            ? translate(
                zh,
                "If registration expires before the table fills, registered seats get their full stakes back without a host fee. Gas already spent is not refunded.",
              )
            : translate(
                zh,
                "Everyone stakes the same amount. All seats contribute to the moderator draw. Open your contribution when the room fills.",
              )}
        </p>
      )}
      {g.phase === "vote" && (
        <p>
          {g.candidates.length < g.alive.length &&
            "Runoff · Only tied candidates are eligible. "}
          {translate(zh, "Votes are public and final.")}
        </p>
      )}
      {g.phase === "check" && (
        <p role="status">
          {g.fallen.length
            ? g.fallen.map(name).join(", ") + " eliminated"
            : "Peaceful night · Everyone survived"}
        </p>
      )}
      {!closed && <Deadline g={g} who={who} now={now} />}
      {!closed && (
        <div className="clock-notes">
          {!!g.pending.length && (
            <p>Waiting for {g.pending.map(name).join(", ")}</p>
          )}
          {g.capped ? (
            <p>
              Round limit applies.{" "}
              {g.at_risk[who]
                ? "Potential penalty · " + g.at_risk[who] + " " + unit
                : "No absence penalty for this seat."}
            </p>
          ) : (
            g.pending.includes(who) && (
              <p>
                {inGrace
                  ? "Act now."
                  : "The final 30 seconds are a grace period."}{" "}
                {g.at_risk[who]
                  ? "Potential penalty · " + g.at_risk[who] + " " + unit
                  : "No deposit currently at risk."}
              </p>
            )
          )}
          {app && (
            <p>
              Block time decides acceptance. Anyone can submit an expired turn.
            </p>
          )}
        </div>
      )}
      {g.phase === "lobby" && !member && blocked && (
        <aside>
          Registration paused. Check your reserved wallet, available funds, fee
          margin and node sync.
        </aside>
      )}
    </>
  );
}
