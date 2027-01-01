import { messages } from "./messages";
import { useSyncExternalStore } from "react";
const key = "moonfall-language";
let chinese = false;
try {
  chinese = localStorage.getItem(key) === "zh-Hant";
} catch {
  /* keep the session default */
}
const listeners = new Set<() => void>();
function listen(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function update() {
  document.documentElement.lang = chinese ? "zh-Hant" : "en";
  for (const notify of listeners) notify();
}
if (typeof document !== "undefined") update();
export function useChinese() {
  return useSyncExternalStore(
    listen,
    () => chinese,
    () => false,
  );
}
export function Language() {
  const zh = useChinese();
  return (
    <button
      type="button"
      className="quiet language"
      aria-label="Language · 語言"
      onClick={() => {
        chinese = !zh;
        try {
          localStorage.setItem(key, chinese ? "zh-Hant" : "en");
        } catch {
          /* memory only */
        }
        update();
      }}
    >
      {zh ? "English" : "繁體中文"}
    </button>
  );
}

export const rolesZh: Record<string, string> = {
  W: "狼人",
  V: "平民",
  C: "女巫",
  H: "獵人",
  S: "預言家",
  "?": "身分無效",
};
export const phasesZh: Record<string, string> = {
  lobby: "報名入座",
  draw: "抽選主持人",
  deal: "分配身分",
  confirm: "確認身分",
  night: "天黑請閉眼",
  resolve: "結算夜間行動",
  vote: "白天投票",
  check: "確認勝負",
  audit: "驗證對局",
  closed: "對局紀錄",
};

export function localMessage(value: string, zh: boolean) {
  return zh ? (messages[value.replace(/^Error: /, "")] ?? value) : value;
}
