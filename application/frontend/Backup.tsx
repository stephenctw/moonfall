import { useState } from "react";
import { backup, restore } from "./crypto";
import { type Game } from "./model";

export function Backup({
  g,
  who,
  restored,
}: {
  g: Game;
  who: string;
  restored: () => void;
}) {
  const [password, setPassword] = useState(""),
    [message, show] = useState("");
  async function save() {
    try {
      await downloadSeat(g, who, password);
      setPassword("");
      show("Keep this file and the passphrase private.");
    } catch (err) {
      show(String(err));
    }
  }
  async function load(file: File) {
    try {
      if (file.size > 4096) throw Error("Invalid backup");
      await restore(g, who, password, await file.text());
      setPassword("");
      show("Game key restored.");
      restored();
    } catch {
      show("Could not unlock this seat. Check the backup and passphrase.");
    }
  }
  return (
    <details id="seat-backup">
      <summary>Back up or restore this seat</summary>
      <p>
        InputBox stores submitted actions. Save your private game key before
        changing devices. This file excludes wallet and auto-sign keys.
      </p>
      <label>
        Backup passphrase · at least 12 characters
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <button disabled={password.length < 12} onClick={save}>
        Download encrypted key
      </button>
      <label>
        Restore encrypted key
        <input
          type="file"
          accept=".json"
          disabled={password.length < 12}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void load(file);
            e.target.value = "";
          }}
        />
      </label>
      <p role="status">{message}</p>
    </details>
  );
}

export async function downloadSeat(
  g: Pick<Game, "id" | "keys">,
  who: string,
  password: string,
) {
  const data = await backup(g, who, password);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([data], { type: "application/json" }),
  );
  link.download =
    g.id + "-" + who.slice(-6) + "-" + g.keys[who].slice(-8) + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
