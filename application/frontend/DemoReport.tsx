import { usePlayerName } from "../../infrastructure/networking/players";
import type { Game } from "./model";
import { labels } from "./Scene";
export function Report({
  g,
  challenge,
  busy,
}: {
  g: Game;
  challenge: () => void;
  busy: boolean;
}) {
  const name = usePlayerName();
  const fault = g.result.violations?.[0];
  return (
    <>
      <h2>
        {g.result.status === "incomplete"
          ? "Match interrupted"
          : fault
            ? fault.actor === g.moderator
              ? "Moderator caught"
              : "Invalid order"
            : g.result.winner === "village"
              ? "Villagers win"
              : g.result.winner === "wolf"
                ? g.capacity === 9
                  ? "Wolves win"
                  : "Wolf wins"
                : "Match interrupted"}
      </h2>
      {g.result.missing && (
        <p>
          Time expired during {g.result.missing}. Missing seats ·{" "}
          {g.result.pending?.map(name).join(", ")}
        </p>
      )}
      {fault?.expected && (
        <p>
          <strong>{fault.reason}</strong> · The wolf targeted{" "}
          {name(fault.expected)}. {name(fault.actor)} announced{" "}
          {name(fault.actual!)} ({labels[g.result.roles?.[fault.actual!] ?? ""]}
          ) instead. Replay invalidated the win and slashed the moderator’s full
          stake.
        </p>
      )}
      {fault && !fault.expected && (
        <p>
          {name(fault.actor)} · {fault.reason}
        </p>
      )}
      {g.stake === 0 ? (
        <p>Pack · No stake or payout</p>
      ) : (
        <>
          <small>mCTSI · {g.stake} per seat</small>
          <table>
            <thead>
              <tr>
                <th>Seat</th>
                <th>Return</th>
                <th>Net</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(g.result.payouts).map(([p, n]) => (
                <tr key={p}>
                  <td>
                    {p === "deployer"
                      ? "Host"
                      : name(p) + (p === g.moderator ? " · Mod" : "")}
                  </td>
                  <td>{n}</td>
                  <td>{n - (p === "deployer" ? 0 : g.stake)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {g.challenges.length ? (
        <p role="status">
          Challenge verified · Replay confirmed the same result and payouts.
        </p>
      ) : (
        <button disabled={busy} onClick={challenge}>
          Challenge result
        </button>
      )}
      <p>
        A player challenge reruns the game verifier. A PRT dispute between
        validators runs separately.
      </p>
    </>
  );
}
