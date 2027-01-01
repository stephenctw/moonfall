import type { Game } from "./model";
type Event = Game["history"][number];
export const seatActions: Record<string, string> = {
  join: "Joined",
  draw: "Entered draw",
  deal: "Dealt roles",
  confirm: "Confirmed role",
  move: "Order sent",
  kill: "Resolved orders",
  vote: "Voted",
  check: "Checked victory",
  timeout: "Timeout",
};

export function casualties(e: Event): string[] {
  if (e.action !== "kill") return [];
  return typeof e.value === "string"
    ? [e.value]
    : Array.isArray(e.value)
      ? e.value
      : ((e.value as { fallen?: string[] }).fallen ?? []);
}
export function summary(
  e: Event,
  name: (address: string) => string,
  zh: boolean,
) {
  const actor =
    e.actor === "0x" + "0".repeat(40) ? "Practice timer" : name(e.actor);
  if (zh) {
    const actions: Record<string, string> = {
      join: "報名",
      draw: "公開抽籤資料",
      deal: "發送加密身分",
      confirm: "確認身分",
      move: "送出加密行動",
      check: e.value === "finish" ? "請求最終驗證" : "遊戲繼續",
      vote: "投給 " + name(String(e.value)),
      kill:
        e.action !== "kill"
          ? ""
          : typeof e.value === "string"
            ? "公佈受害者 " + name(e.value)
            : !Array.isArray(e.value) && !("fallen" in (e.value as object))
              ? "發送私人報告"
              : "出局 · " + (casualties(e).map(name).join("、") || "無人"),
      timeout: "逾時",
    };
    return actor + " · " + (actions[e.action] ?? e.action);
  }
  const detail: Record<string, string> = {
    join: "registered",
    draw: "opened a draw commitment",
    deal: "dealt encrypted roles",
    confirm: "confirmed a role",
    move: "submitted an encrypted order",
    check:
      e.value === "finish" ? "Requested final verification" : "Play continues",
    vote: "voted for " + name(String(e.value)),
    kill:
      e.action === "kill" && typeof e.value !== "string"
        ? !Array.isArray(e.value) && !("fallen" in (e.value as object))
          ? "Delivered private reports"
          : "Casualties · " + (casualties(e).map(name).join(", ") || "None")
        : "Moderator announced " + name(String(e.value)) + " as the victim",
  };
  return actor + " · " + (detail[e.action] ?? e.action);
}

export function revealed(g: Game, index: number, name: (p: string) => string) {
  const raw = g.result.orders?.[index];
  if (g.phase !== "closed" || raw === undefined) return "";
  const actor = g.history[index].actor;
  const role = g.result.roles?.[actor] ?? "?";
  if (raw === "-") return "Noop";
  if (raw === "+") return "Use antidote";
  const target = Object.keys(g.keys).filter((p) => p !== g.moderator)[
    Number(raw)
  ];
  if (!/^[0-7]$/.test(raw) || !target) return "Invalid order";
  const verb: Record<string, string> = {
    W: "Hunt",
    S: "Inspect",
    C: "Poison",
    H: "Shoot",
  };
  return (verb[role] ?? "Invalid target") + " · " + name(target);
}
