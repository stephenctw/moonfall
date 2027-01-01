import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { Game } from "./model";
import { useChinese } from "./Language";

export function sharedPosition(g: Game) {
  const params = new URLSearchParams(location.search);
  const step = params.get("event") || "";
  if (
    g.phase !== "closed" ||
    params.get("room") !== g.id ||
    params.get("watch") !== "1" ||
    !/^\d{1,7}$/.test(step)
  )
    return;
  const index = Number(step);
  if (index >= 1 && index <= g.history.length) return index;
}
export function ReplayLink({ g, position }: { g: Game; position: number }) {
  const zh = useChinese();
  const [last, remember] = useState({ href: "", status: "" });
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("room", g.id);
  url.searchParams.set("watch", "1");
  url.searchParams.set("event", String(position));
  url.hash = "match-history";
  const status = last.href === url.href ? last.status : "";
  const set = (message: string) =>
    remember({ href: url.href, status: message });
  const outcome =
    g.result.status === "invalid"
      ? zh
        ? "驗證發現違規"
        : "Violation found"
      : g.result.winner === "village"
        ? zh
          ? "好人獲勝"
          : "Village won"
        : g.result.winner === "wolf"
          ? zh
            ? "狼人獲勝"
            : "Wolves won"
          : zh
            ? "未完成"
            : "Incomplete";
  const title = "Moonfall · " + g.id + " · " + outcome;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url.href);
      set(zh ? "已複製" : "Copied");
    } catch {
      set(zh ? "請手動複製下方網址" : "Select and copy the link below.");
    }
  }
  return (
    <details className="share-replay">
      <summary>{zh ? "分享結果與重播" : "Share result and replay"}</summary>
      <h3>{title}</h3>
      <p>
        {zh ? "觀戰連結 · 第 " : "Spectator link · Event "}
        {position}/{g.history.length}
      </p>
      <p>
        {zh
          ? "開啟連結可查看本局公開紀錄。"
          : "Anyone with access can review the public match history."}{" "}
        {local &&
          (zh
            ? "本機連結只適用於此裝置，且需要同一個遊戲伺服器。"
            : "Local links require this device and the same running game server.")}
      </p>
      <input
        aria-label={zh ? "重播網址" : "Replay link"}
        readOnly
        value={url.href}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="bar">
        <button onClick={copy}>{zh ? "複製連結" : "Copy replay link"}</button>
        {!local && navigator.share && (
          <button
            onClick={() =>
              navigator
                .share({ title, text: title, url: url.href })
                .catch(() =>
                  set(zh ? "請複製連結" : "Use the copy button to share."),
                )
            }
          >
            {zh ? "分享" : "Share"}
          </button>
        )}
      </div>
      <span role="status">{status}</span>
      {!local && <QRCodeSVG value={url.href} marginSize={3} size={152} />}
    </details>
  );
}
