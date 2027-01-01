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

const messages: Record<string, string> = {
  "Enter a positive CTSI amount": "請輸入大於零的 CTSI 金額。",
  "A transfer is awaiting Cartesi. Check Wallet activity before submitting another.":
    "交易正在等待 Cartesi 處理。請先檢查錢包紀錄，再決定是否重送。",
  "Portal approved. Confirm the deposit to move CTSI to L2.":
    "Portal 已獲授權。請確認存入交易，將 CTSI 轉到 L2。",
  "Allowance changed. Review the amount again.":
    "授權額度已變更，請重新確認金額。",
  "Deposit mined on L1. Wait for the L2 balance to update before playing.":
    "存款已在 L1 確認。請等待 L2 餘額更新後再開始遊戲。",
  "Mined. Check the rollup balance before retrying.":
    "交易已確認。重試前請檢查 L2 餘額。",
  "Amount exceeds available balance": "金額超過可用餘額。",
  "Connect the deployer wallet": "請連接部署者錢包。",
  "Wrong network": "錢包網路錯誤。",
  "Install MetaMask first": "請先安裝 MetaMask。",
  "Connect MetaMask first": "請先連接 MetaMask。",
  "Reconnect the selected wallet": "請重新連接指定的錢包。",
  "Already claimed": "已領取",
  "Ready to claim": "可以領取",
  "Proof unavailable. Check again later.": "目前無法取得證明，請稍後再查詢。",
  "Checking finality…": "檢查最終確認狀態…",
  "Voucher issued · Waiting for the output proof":
    "已開立憑證，正在等待輸出證明",
  "That name is already taken in this room.": "此房間已有相同名稱。",
  "Room unavailable": "房間已無法使用。",
  "Connection changed. Retry.": "連線狀態已改變，請重試。",
  "Waiting for the Cartesi node": "正在等待 Cartesi 節點",
  "Wrong victim": "主持人公佈了錯誤的受害者",
  "Invalid night order": "無效的夜間行動",
  "Finalized by Dave": "Dave 已完成最終確認",
  "Waiting for the output proof": "等待輸出證明",
  "Waiting for the input epoch to seal": "等待輸入週期封存",
  "Waiting for epoch acceptance": "等待驗證週期確認",
  "Consensus unavailable": "目前無法取得共識狀態",
  "Join chat": "加入聊天",
  "Leave chat": "離開聊天",
  Connecting: "連線中",
  Win: "勝",
  Loss: "敗",
  Moderated: "主持",
  verified: "驗證通過",
  invalid: "違規",
  timeout: "逾時",
};
export function localMessage(value: string, zh: boolean) {
  return zh ? (messages[value.replace(/^Error: /, "")] ?? value) : value;
}
