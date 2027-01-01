import { translate } from "./messages";
import { useChinese } from "./Language";
import { usePlayerName } from "../../infrastructure/networking/players";
import { Game } from "./model";
export function Ballots({ g, go }: { g: Game; go: (step: number) => void }) {
  const zh = useChinese(),
    name = usePlayerName();
  const turns = new Map<
    number,
    { last: number; counts: Map<string, number>; total: number }
  >();
  g.history.forEach((e, i) => {
    if (e.action !== "vote" || typeof e.value !== "string") return;
    const ballot = turns.get(e.turn) ?? {
      last: 0,
      counts: new Map<string, number>(),
      total: 0,
    };
    ballot.counts.set(e.value, (ballot.counts.get(e.value) ?? 0) + 1);
    ballot.last = i + 1;
    ballot.total++;
    turns.set(e.turn, ballot);
  });
  if (!turns.size) return null;
  return (
    <details>
      <summary>
        {translate(zh, "Voting breakdown")} · {turns.size}
      </summary>
      {[...turns].map(([turn, b]) => (
        <section key={turn}>
          <h3>
            {translate(zh, "Turn")} {turn} · {b.total} {translate(zh, "votes")}
          </h3>
          {[...b.counts]
            .sort((a, b) => b[1] - a[1])
            .map(([p, count]) => (
              <label key={p}>
                {name(p)} · {count}/{b.total}
                <progress value={count} max={b.total} />
              </label>
            ))}
          <button className="quiet" onClick={() => go(b.last)}>
            {translate(zh, "Jump to last ballot")}
          </button>
        </section>
      ))}
    </details>
  );
}
