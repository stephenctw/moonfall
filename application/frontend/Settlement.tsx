import { translate } from "./messages";
import { useChinese } from "./Language";
import { Earnings } from "./Earnings";
import { unit } from "../../infrastructure/deployment/deployment";
import { type Game } from "./model";
import { usePlayerName } from "../../infrastructure/networking/players";
export function Settlement({
  g,
  who,
  rate,
}: {
  g: Game;
  who: string;
  rate: number;
}) {
  const name = usePlayerName(),
    zh = useChinese(),
    member = !!g.keys[who];
  return (
    <article className="replay">
      <h2>{zh ? "結算" : "Settlement"}</h2>
      {member && <Earnings {...{ g, who, rate }} />}
      <p>
        {g.result.missing === "lobby"
          ? translate(
              zh,
              "Registration expired before the room filled. Full stakes returned. Host fee · 0.",
            )
          : g.result.timeout
            ? (g.result.timeout === "round" ? "Round limit" : "Turn timeout") +
              " during " +
              g.result.missing +
              " · " +
              (g.result.pending?.map(name).join(", ") || "No required seats")
            : g.result.status === "incomplete"
              ? "No winner. Each seat receives its stake less the 4% host fee."
              : "Returns include the original deposit where applicable."}
      </p>
      {Object.entries(g.result.waived || {}).map(([p, reason]) => (
        <p key={p}>
          Absence waived · {name(p)} · {reason}
        </p>
      ))}
      {Object.entries(g.result.payouts).map(([p, amount]) => (
        <div className="bar" key={p}>
          <span>{p === "deployer" ? "Server operator" : name(p)}</span>
          <span>
            {g.result.penalties?.[p]
              ? "Penalty −" + g.result.penalties[p] + " · "
              : ""}
            {amount} {unit}
          </span>
        </div>
      ))}
    </article>
  );
}
