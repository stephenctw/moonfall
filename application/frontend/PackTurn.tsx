import { packChoices } from "./pack";
import { useState, useEffect, useRef } from "react";
import { NOOP, seats } from "./crypto";
import { usePlayerName } from "../../infrastructure/networking/players";
import type { Game } from "./model";

export function PackTurn({
  g,
  who,
  submit,
  busy,
}: {
  g: Game;
  who: string;
  submit: (order: string) => void;
  busy: boolean;
}) {
  const name = usePlayerName();
  const [choice, set] = useState<Awaited<ReturnType<typeof packChoices>>>();
  const [target, pick] = useState("");
  const [error, fail] = useState(false);
  const sent = useRef(false);
  const send = useRef(submit);
  send.current = submit;
  useEffect(() => {
    let active = true;
    packChoices(g, who)
      .then((c) => {
        if (active) set(c);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [g.turn, who]);
  useEffect(() => {
    if (choice?.label !== "Noop" || sent.current || busy) return;
    const timer = setTimeout(
      () => {
        sent.current = true;
        send.current(NOOP);
      },
      1500 + Math.random() * 6500,
    );
    return () => clearTimeout(timer);
  }, [choice, busy]);
  if (error)
    return <p>Unable to read private instructions. Restore your seat key.</p>;
  if (!choice) return <p>Reading private instructions…</p>;
  const { mate, prey, canHeal, options, label, pass } = choice;
  if (label === "Noop")
    return (
      <>
        <p>Sending an encrypted Noop automatically.</p>
        <button
          disabled={busy}
          onClick={() => {
            sent.current = true;
            submit(NOOP);
          }}
        >
          Noop
        </button>
      </>
    );
  return (
    <>
      {mate && (
        <p>
          Wolf teammate · {name(mate)}. The first valid attack counts. You may
          target either wolf.
        </p>
      )}
      {label === "Poison" && (
        <p>
          {prey
            ? "Attacked · " +
              name(prey) +
              (prey === who ? " · You cannot save yourself." : "")
            : "Antidote spent. The target is hidden."}{" "}
          {options.length ? "One poison available." : "Poison spent."}
        </p>
      )}
      {canHeal && (
        <button disabled={busy} onClick={() => submit("+")}>
          Save {name(prey!)}
        </button>
      )}
      {options.length > 0 && (
        <>
          <select
            aria-label="Target"
            value={target}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Choose a player</option>
            {options.map((p) => (
              <option value={p} key={p}>
                {name(p)}
              </option>
            ))}
          </select>
          <button
            disabled={busy || !target}
            onClick={() => submit(String(seats(g).indexOf(target)))}
          >
            {label}
          </button>
        </>
      )}
      {pass && (
        <button disabled={busy} onClick={() => submit(NOOP)}>
          Pass
        </button>
      )}
    </>
  );
}
