import { translate } from "./messages";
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
      ? translate(zh, "Violation found")
      : g.result.winner === "village"
        ? translate(zh, "Village won")
        : g.result.winner === "wolf"
          ? translate(zh, "Wolves won")
          : translate(zh, "Incomplete");
  const title = "Moonfall · " + g.id + " · " + outcome;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url.href);
      set(translate(zh, "Copied"));
    } catch {
      set(translate(zh, "Select and copy the link below."));
    }
  }
  return (
    <details className="share-replay">
      <summary>{translate(zh, "Share result and replay")}</summary>
      <h3>{title}</h3>
      <p>
        {translate(zh, "Spectator link · Event ")}
        {position}/{g.history.length}
      </p>
      <p>
        {translate(
          zh,
          "Anyone with access can review the public match history.",
        )}{" "}
        {local &&
          translate(
            zh,
            "Local links require this device and the same running game server.",
          )}
      </p>
      <input
        aria-label={translate(zh, "Replay link")}
        readOnly
        value={url.href}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="bar">
        <button onClick={copy}>{translate(zh, "Copy replay link")}</button>
        {!local && navigator.share && (
          <button
            onClick={() =>
              navigator
                .share({ title, text: title, url: url.href })
                .catch(() =>
                  set(translate(zh, "Use the copy button to share.")),
                )
            }
          >
            {translate(zh, "Share")}
          </button>
        )}
      </div>
      <span role="status">{status}</span>
      {!local && <QRCodeSVG value={url.href} marginSize={3} size={152} />}
    </details>
  );
}
