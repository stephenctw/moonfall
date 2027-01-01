import { useChinese, rolesZh } from "./Language";
import { useEffect, useState } from "react";
import { usePlayerName } from "../../infrastructure/networking/players";
import { vision } from "./pack";
import type { Game } from "./model";

export const labels: Record<string, string> = {
  W: "Werewolf",
  V: "Villager",
  S: "Seer",
  C: "Witch",
  H: "Hunter",
  "?": "Invalid role",
};
export const actions: Record<string, string> = {
  W: "Hunt",
};
export function Vision({ g, who }: { g: Game; who: string }) {
  const name = usePlayerName();
  const zh = useChinese();
  const [report, set] = useState("");
  useEffect(() => {
    let active = true;
    if (g.phase === "vote" && g.visions?.["hunt:" + g.round]?.[who])
      vision(g, who)
        .then(({ target, answer }) => {
          if (active)
            set(
              answer === "W" || answer === "V"
                ? name(target) +
                    (zh
                      ? answer === "W"
                        ? " 是狼人"
                        : " 是好人"
                      : answer === "W"
                        ? " is a wolf"
                        : " is on the village side")
                : zh
                  ? "無法讀取結果"
                  : "Unreadable report",
            );
        })
        .catch(() => {
          if (active) set(zh ? "查驗結果暫時無法取得" : "Report unavailable");
        });
    return () => {
      active = false;
    };
  }, [g.turn, who, zh]);
  return g.phase === "vote" && report ? (
    <p>
      {zh ? "私人查驗結果" : "Private vision"} · {report}
    </p>
  ) : null;
}

export function Ambience() {
  const [wind, set] = useState<AudioContext>();
  useEffect(
    () => () => {
      void wind?.close();
    },
    [wind],
  );
  if (!window.AudioContext) return null;
  function toggle() {
    if (wind) return set(undefined);
    const ctx = new AudioContext(),
      source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      volume = ctx.createGain();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++)
      data[i] =
        (Math.random() * 2 - 1) *
        (0.6 + 0.3 * Math.cos((i * 2 * Math.PI) / data.length));
    source.buffer = buffer;
    source.loop = true;
    filter.type = "lowpass";
    filter.frequency.value = 480;
    volume.gain.value = 0.13;
    source.connect(filter).connect(volume).connect(ctx.destination);
    source.start();
    set(ctx);
  }
  return (
    <button className="quiet" aria-pressed={!!wind} onClick={toggle}>
      Wind · {wind ? "on" : "off"}
    </button>
  );
}

export function Scene({ g }: { g: Game }) {
  const name = usePlayerName();
  const zh = useChinese();
  if (g.phase === "closed" && g.result.roles)
    return (
      <section className="reveal">
        <small>{zh ? "最終身分揭曉" : "Final reveal"}</small>
        <h2>
          {g.result.winner === "wolf"
            ? zh
              ? "狼人獲勝"
              : "The pack takes the village"
            : g.result.winner === "village"
              ? zh
                ? "好人獲勝"
                : "The village survives"
              : zh
                ? "驗證報告"
                : "Audit report"}
        </h2>
        <div className="bar">
          {Object.keys(g.keys).map((p, i) => (
            <span key={p} style={{ animationDelay: i * 120 + "ms" }}>
              {name(p)} ·{" "}
              {p === g.moderator
                ? zh
                  ? "主持人"
                  : "Moderator"
                : ((zh ? rolesZh : labels)[g.result.roles![p]] ??
                  (zh ? "未知" : "Unknown"))}
            </span>
          ))}
        </div>
      </section>
    );
  return (
    <>
      {g.capacity === 9 && (
        <details>
          <summary>{zh ? "九人局 · 夜間能力" : "Pack · Night powers"}</summary>
          {zh ? (
            "兩名狼人共用一次襲擊，以 InputBox 收到的第一個有效指令為準。預言家能查驗陣營。女巫各有一瓶解藥與毒藥，每晚限用一瓶，不可自救。獵人中毒不能開槍。狼人淘汰所有平民或所有神職即獲勝。好人須淘汰兩名狼人。"
          ) : (
            <>
              Two wolves share one attack. The first valid order in InputBox
              wins. The Seer learns a side. The Witch has one antidote and one
              poison, can use one per night and cannot save herself. A poisoned
              Hunter cannot shoot. Wolves win by eliminating all ordinary
              villagers or all special roles. The village wins by eliminating
              both wolves.
            </>
          )}
        </details>
      )}
      {(g.phase === "night" || g.phase === "vote") && (
        <div aria-hidden="true" key={g.phase} className={"sky " + g.phase} />
      )}
    </>
  );
}
