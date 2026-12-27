import { useRef } from "react";
import { type Game } from "./model";
import { usePlayerName } from "../../infrastructure/networking/players";

const icons = {
  moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z M17 2v6m-3-3h6m1 4v3m-1.5-1.5h3",
  bell: "M5 16v-6a7 7 0 0 1 14 0v6l2 2H3l2-2Zm5 5h4",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14",
  people:
    "M14 20v-2a6 6 0 0 0-12 0v2M8 3a4 4 0 1 0 .01 8A4 4 0 0 0 8 3Zm8 1a4 4 0 0 1 0 7m1 3q5 1 5 6",
  add: "M12 5v14M5 12h14",
  fire: "M3 22l18-4m0 4L3 18m6-2C2 12 8 9 8 5l2 3q4-3 2-7c9 7 9 12 3 15 1-3-2-4-2-6-1 3-4 3-4 6Z",
  sun: "M12 7a5 5 0 1 0 .01 10A5 5 0 0 0 12 7M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
};
export function Icon({ id }: { id: keyof typeof icons }) {
  return (
    <svg
      className="icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[id]} />
    </svg>
  );
}

export function Guide({ demo = false }: { demo?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className="guide" onClick={() => dialog.current?.showModal()}>
        <Icon id="book" /> How to play
      </button>
      <dialog ref={dialog} aria-labelledby="guide-title">
        <div className="bar">
          <h2 id="guide-title">How to play</h2>
          <button
            className="quiet"
            aria-label="Close guide"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        {demo ? (
          <>
            <h3>Choose a Devnet table</h3>
            <p>
              Play alone or share a screen with a friend. The computer fills
              every remaining seat, including the moderator. Only open your own
              role. You can also watch a match or catch a dishonest moderator.
            </p>
          </>
        ) : (
          <>
            <h3>Gather your table</h3>
            <p>
              Reserve or leave for free. Once all seats are ready, the first
              seat starts registration. Register each seat to enter the
              moderator draw.
            </p>
          </>
        )}
        <h3>Night · Keep your role secret</h3>
        <p>
          Classic has four villagers and one wolf. Pack adds a second wolf, a
          Seer, a Witch and a Hunter with three ordinary villagers. Night
          actions are encrypted. The moderator announces the victim. Fallen
          players keep their roles secret until the final audit.
        </p>
        <h3>Day · Find the wolf</h3>
        <p>
          {!demo && "Discuss suspicions in village chat. "} Select a player,
          then confirm your public vote. Votes are final. Everyone votes again
          for the tied leaders. Ties above three are drawn down to three
          candidates. After three revotes or when another revote cannot fit, a
          replayable draw eliminates one remaining tied leader.
        </p>
        <h3>Winning and verification</h3>
        <p>
          The village wins by eliminating every wolf. Wolves win by reaching
          parity. The moderator publishes evidence for replay. Players can
          challenge the result.
        </p>
        {demo ? (
          <p>
            Anvil wallets stake mock CTSI. Deadlines run on chain time. Leaving
            early can forfeit your stake.
          </p>
        ) : (
          <p>
            The host earns 4% per registered seat in a full room. Missing a
            required turn can cost your entire deposit. Winnings are provisional
            until Dave finalizes the result.
          </p>
        )}
      </dialog>
    </>
  );
}

// Seat appearance depends only on public registration order.
const colors = [
  "#efad79",
  "#b6a2f0",
  "#7ed0c9",
  "#8cb3ec",
  "#e497ab",
  "#bdcf7e",
];
export function Village({
  g,
  who,
  options,
  target,
  pick,
  labels,
  avatars = {},
}: {
  g: Game;
  who: string;
  options: string[];
  target: string;
  pick: (p: string) => void;
  avatars?: Record<string, string>;
  labels: Record<string, string>;
}) {
  const name = usePlayerName();
  const players = Object.keys(g.keys);
  const voting = g.phase === "vote";
  const votes = Object.values(g.votes);
  return (
    <section className="village">
      <div className="bar">
        <h2>
          <Icon id="people" /> The village
        </h2>
        <small>
          {voting
            ? `${votes.length}/${g.alive.length} voted`
            : g.moderator
              ? g.alive.length + " alive"
              : players.length + "/" + g.capacity + " seated"}
        </small>
      </div>
      {voting && g.revotes > 0 && (
        <p role="status">
          <strong>Revote {g.revotes}</strong> ·{" "}
          {g.candidates.length === 3 ? "Three candidates remain. " : ""}
          Everyone still alive votes again. Choose from{" "}
          {g.candidates.map(name).join(", ")}.
        </p>
      )}
      <div className="seats">
        {players.map((p, i) => {
          const role = g.result.roles?.[p];
          const done =
            g.phase === "draw"
              ? !g.pending.includes(p)
              : g.phase === "night"
                ? g.moves[p]
                : voting
                  ? g.votes[p]
                  : g.phase === "confirm"
                    ? g.confirmed.includes(p)
                    : false;
          const fallen =
            g.moderator && p !== g.moderator && !g.alive.includes(p);
          const count = votes.filter((v) => v === p).length;
          const selectable = options.includes(p);
          return (
            <article
              key={p}
              className={[
                "seat",
                who === p ? "me" : "",
                fallen ? "fallen" : "",
                selectable ? "eligible" : "",
                selectable && target === p ? "selected" : "",
              ].join(" ")}
            >
              <div
                className="avatar"
                style={{ color: colors[i % colors.length] }}
                aria-hidden="true"
              >
                {avatars[p] || name(p).replace(/^0x/, "")[0]}
                <span>{i + 1}</span>
              </div>
              <div>
                <h3 title={p}>
                  {name(p)} {done ? "✓" : ""}
                  {p === who && <em>You</em>}
                </h3>
                <p>
                  {!g.moderator
                    ? "Awaiting draw"
                    : p === g.moderator
                      ? "Moderator"
                      : fallen
                        ? "Fallen" + (role ? " · " + labels[role] : "")
                        : role
                          ? labels[role]
                          : "Alive"}
                </p>
              </div>
              {voting && g.alive.includes(p) && (
                <div className="ballot">
                  <b>
                    {g.candidates.includes(p)
                      ? count + (count === 1 ? " vote" : " votes")
                      : "Off ballot"}
                  </b>
                  {g.votes[p] && <p>Voted for {name(g.votes[p])}</p>}
                </div>
              )}
              {selectable && (
                <button
                  className="choose"
                  aria-label={"Select " + name(p)}
                  aria-pressed={target === p}
                  onClick={() => {
                    pick(p);
                    if (window.matchMedia("(max-width:740px)").matches)
                      document
                        .getElementById("turn-controls")
                        ?.scrollIntoView({ block: "nearest" });
                  }}
                />
              )}
            </article>
          );
        })}
        {g.phase === "lobby" &&
          Array.from({ length: g.capacity - players.length }, (_, i) => (
            <div key={i} className="vacant">
              <Icon id="people" /> Open seat {players.length + i + 1}
            </div>
          ))}
      </div>
    </section>
  );
}
