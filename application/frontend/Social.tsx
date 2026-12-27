import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { avatars, cleanName } from "../../infrastructure/networking/names";
import { chatUrl } from "../../infrastructure/deployment/deployment";

export function Avatar({
  value,
  change,
}: {
  value: string;
  change: (s: string) => void;
}) {
  return (
    <label>
      Avatar
      <select value={value} onChange={(e) => change(e.target.value)}>
        {avatars.map((symbol) => (
          <option key={symbol} value={symbol}>
            {symbol || "Initial"}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Invite({ id }: { id: string }) {
  const [watch, set] = useState(false),
    [status, report] = useState("");
  const link = new URL(location.pathname, location.origin);
  link.searchParams.set("room", id);
  if (watch) link.searchParams.set("watch", "1");
  return (
    <details className="invite">
      <summary>Invite friends · Link and QR</summary>
      <label>
        <input
          type="checkbox"
          checked={watch}
          onChange={(e) => {
            set(e.target.checked);
            report("");
          }}
        />{" "}
        Spectator link
      </label>
      <QRCodeSVG value={link.href} marginSize={4} size={164} />
      <input
        aria-label="Room link"
        readOnly
        value={link.href}
        onFocus={(e) => e.target.select()}
      />
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link.href);
            report("Copied");
          } catch {
            report("Select the link to copy it");
          }
        }}
      >
        Copy link
      </button>{" "}
      {status}
      {["localhost", "127.0.0.1"].includes(location.hostname) && (
        <p>Local link · Works only on this device</p>
      )}
    </details>
  );
}
type Profile = {
  id: string;
  names: Record<string, string>;
  avatars: Record<string, string>;
};
export function useProfile(id: string, registered: boolean) {
  const [profile, set] = useState<Profile>();
  useEffect(() => {
    if (!id || !chatUrl || !registered || !/^[a-z0-9-]{1,32}$/.test(id)) return;
    let timer: number,
      attempts = 0,
      ws: WebSocket;
    function request() {
      ws = new WebSocket(chatUrl.replace(/\/+$/, "") + "/profiles/" + id);
      ws.onmessage = (e) => {
        try {
          const data: Profile = JSON.parse(e.data);
          if (!data) {
            if (++attempts < 4) timer = window.setTimeout(request, 3500);
            return;
          }
          if (
            Object.entries(data.names).every(
              ([p, n]) =>
                /^0x[0-9a-f]{40}$/.test(p) &&
                cleanName(n) === n &&
                avatars.includes(data.avatars[p]),
            ) &&
            Object.values(data.avatars).every((a) => avatars.includes(a))
          )
            set({ ...data, id });
        } catch {
          /* Fall back to wallet addresses. */
        }
      };
    }
    request();
    return () => {
      clearTimeout(timer);
      ws.onmessage = null;
      ws.close();
    };
  }, [id, registered]);
  return profile?.id === id ? profile : undefined;
}
