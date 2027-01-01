import { useEffect, useState } from "react";
import { app, chain, unit } from "../../infrastructure/deployment/deployment";
import type { Game } from "./model";
import { localMessage, useChinese, rolesZh } from "./Language";
import { labels } from "./Scene";
import { inspect } from "../../infrastructure/cartesi/network";
type Entry = {
  role?: string;
  moderatorFault?: boolean;
  id: string;
  result: string;
  net: number;
  time: number;
};
function key(who: string) {
  return ["moonfall-history", chain.id, app, who].join("/");
}
function load(who: string): Entry[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key(who)) || "[]");
    return rows.filter(
      (r: Entry) =>
        /^[a-z0-9-]{1,32}$/.test(r.id) &&
        Number.isSafeInteger(r.net) &&
        typeof r.result === "string",
    );
  } catch {
    return [];
  }
}
export function remember(g: Game, who: string) {
  if (!app || !who || !g.keys[who] || !g.result.status) return;
  const previous = load(who);
  const side = g.result.roles?.[who] === "W" ? "wolf" : "village";
  const result =
    g.result.status !== "verified"
      ? g.result.status
      : g.moderator === who
        ? "Moderated"
        : g.result.winner === side
          ? "Win"
          : "Loss";
  const role = g.moderator === who ? "Moderator" : g.result.roles?.[who];
  const moderatorFault =
    role === "Moderator"
      ? !!(
          g.result.penalties?.[who] ||
          g.result.violations?.some((v) => v.actor === who) ||
          g.result.pending?.includes(who)
        )
      : undefined;
  const net = (g.result.payouts[who] ?? 0) - g.stake;
  if (
    previous.some(
      (r) =>
        r.id === g.id &&
        r.result === result &&
        r.net === net &&
        r.role === role,
    )
  )
    return;
  try {
    localStorage.setItem(
      key(who),
      JSON.stringify([
        {
          id: g.id,
          result,
          net,
          role,
          moderatorFault,
          time: g.history.at(-1)?.time,
        },
        ...previous.filter((r) => r.id !== g.id),
      ]),
    );
    window.dispatchEvent(new Event("moonfall-history"));
  } catch {
    /* Storage is optional. */
  }
}
const loading = new Set<string>();
export async function rememberSettled(id: string, who: string) {
  const k = key(who) + "/" + id;
  if (
    !who ||
    loading.has(k) ||
    load(who).some((r) => r.id === id) ||
    !Object.keys(localStorage).some((s) =>
      s.startsWith(["moonfall", app, id, who, ""].join("/")),
    )
  )
    return;
  loading.add(k);
  try {
    remember(await inspect(id), who);
  } finally {
    loading.delete(k);
  }
}
export function History({
  who,
  open,
}: {
  who: string;
  open: (id: string) => void;
}) {
  const zh = useChinese();
  const [rows, set] = useState(() => load(who));
  useEffect(() => {
    const refresh = () => set(load(who));
    refresh();
    window.addEventListener("moonfall-history", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("moonfall-history", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [who]);
  if (!rows.length) return null;
  const wins = rows.filter((r) => r.result === "Win").length;
  const played = wins + rows.filter((r) => r.result === "Loss").length;
  const mods = rows.filter((r) => r.role === "Moderator");
  const roles = Object.entries(labels)
    .filter(([code]) => code !== "?")
    .map(([code, label]) => ({
      label: zh ? rolesZh[code] : label,
      count: rows.filter((r) => r.role === code).length,
    }))
    .sort((a, b) => b.count - a.count);
  const top = roles.filter((r) => r.count && r.count === roles[0].count);
  return (
    <details>
      <summary>
        {zh ? "我的對局" : "My matches"} · {wins} {zh ? "勝" : "wins"} ·{" "}
        {played - wins} {zh ? "敗" : "losses"} ·{" "}
        {rows.reduce((sum, r) => sum + r.net, 0)} {unit}
      </summary>
      <p>
        {zh ? "此瀏覽器紀錄" : "Lifetime on this browser"} · {rows.length} ·{" "}
        {zh
          ? "未扣手續費，以最終結算為準"
          : "Before gas and subject to finality"}
      </p>
      {!!played && (
        <>
          <label>
            {zh
              ? "勝率（已驗證的玩家對局）"
              : "Win rate in verified player games"}{" "}
            · {Math.round((100 * wins) / played)}%
            <progress value={wins} max={played} />
          </label>
        </>
      )}
      {!!top.length && (
        <p>
          {zh ? "最常扮演" : "Most played"} ·{" "}
          {top.map((r) => r.label).join(", ")} ({top[0].count})
        </p>
      )}
      {!!mods.length && (
        <p>
          {zh ? "主持人" : "Moderator"} ·{" "}
          {mods.filter((r) => !r.moderatorFault).length}/{mods.length}{" "}
          {zh
            ? "場無主持人違規紀錄"
            : "games without a recorded moderator fault"}
        </p>
      )}
      <p>{zh ? "最近 100 場" : "Latest 100 results"}</p>
      {rows.slice(0, 100).map((r) => (
        <button className="room" key={r.id} onClick={() => open(r.id)}>
          {r.id} · {localMessage(r.result, zh)} · {r.net} {unit}
        </button>
      ))}
    </details>
  );
}
