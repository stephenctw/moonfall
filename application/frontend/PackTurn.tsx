import { useChinese } from "./Language";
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
  const zh = useChinese();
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
    return (
      <p>
        {zh
          ? "無法讀取私密指示，請還原座位金鑰。"
          : "Unable to read private instructions. Restore your seat key."}
      </p>
    );
  if (!choice)
    return <p>{zh ? "正在讀取私密指示…" : "Reading private instructions…"}</p>;
  const { mate, prey, canHeal, options, label, pass } = choice;
  if (label === "Noop")
    return (
      <>
        <p>
          {zh
            ? "將自動送出加密的 Noop（不行動）。"
            : "Sending an encrypted Noop automatically."}
        </p>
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
          {zh ? "狼隊友" : "Wolf teammate"} · {name(mate)}
          {zh
            ? "。第一個有效的襲擊指令生效。可以自刀，也可以襲擊隊友。"
            : ". The first valid attack counts. You may target either wolf."}
        </p>
      )}
      {label === "Poison" && (
        <p>
          {prey
            ? (zh ? "被襲擊者 · " : "Attacked · ") +
              name(prey) +
              (prey === who
                ? zh
                  ? " · 不可自救。"
                  : " · You cannot save yourself."
                : "")
            : zh
              ? "解藥已用完，無法得知襲擊目標。"
              : "Antidote spent. The target is hidden."}{" "}
          {zh
            ? options.length
              ? "還有一瓶毒藥。"
              : "毒藥已用完。"
            : options.length
              ? "One poison available."
              : "Poison spent."}
        </p>
      )}
      {canHeal && (
        <button disabled={busy} onClick={() => submit("+")}>
          {zh ? "救人" : "Save"} {name(prey!)}
        </button>
      )}
      {options.length > 0 && (
        <>
          <select
            aria-label={zh ? "行動目標" : "Target"}
            value={target}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">{zh ? "選擇玩家" : "Choose a player"}</option>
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
            {zh
              ? ((
                  {
                    Hunt: "襲擊",
                    Shoot: "開槍",
                    Poison: "下毒",
                    Inspect: "查驗",
                  } as Record<string, string>
                )[label] ?? label)
              : label}
          </button>
        </>
      )}
      {pass && (
        <button disabled={busy} onClick={() => submit(NOOP)}>
          {zh ? "跳過" : "Pass"}
        </button>
      )}
    </>
  );
}
