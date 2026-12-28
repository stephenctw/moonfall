import { useState } from "react";
import {
  cleanName,
  nameHelp,
  available,
} from "../../infrastructure/networking/names";
import { Avatar } from "./Social";
import type { Mode } from "./bots";
type Launch = (
  mode: Mode,
  names: string[],
  capacity?: number,
  avatars?: string[],
) => void;
export const titles: Record<Mode, string> = {
  solo: "Play solo",
  duo: "Pass and play",
  watch: "Watch a match",
  cheat: "Announce the wolf",
  wrongVillager: "Announce the wrong villager",
};
const prompts: Record<Mode, string> = {
  solo: "Play against the bots",
  duo: "Two people on one device",
  watch: "Six bots · spectator mode",
  cheat: "The village appears to win immediately",
  wrongVillager: "The wolf survives and the village votes",
};
export function DemoMenu({ launch }: { launch: Launch }) {
  const [avatars, decorate] = useState(["", ""]);
  const [capacity, size] = useState(6);
  const [setup, choose] = useState<"solo" | "duo">();
  const [error, warn] = useState("");
  if (setup)
    return (
      <section className="demo-menu">
        <form
          className="player-names"
          onSubmit={(event) => {
            event.preventDefault();
            const names = new FormData(event.currentTarget)
              .getAll("player")
              .map(cleanName);
            if (names.some((n) => !n)) return warn(nameHelp);
            if (!available(names[0], names.slice(1)))
              return warn("Choose two different names.");
            launch(setup, names, capacity, avatars.slice(0, names.length));
          }}
        >
          <small>{titles[setup]}</small>
          <select
            aria-label="Table size"
            value={capacity}
            onChange={(e) => size(Number(e.target.value))}
          >
            <option value="6">Classic · 6 seats · 2,500 mCTSI per seat</option>
            <option value="9">Pack · 9 seats</option>
          </select>
          {(setup === "solo"
            ? ["Your name"]
            : ["Player 1 name", "Player 2 name"]
          ).map((label, i) => (
            <div key={label}>
              <Avatar
                value={avatars[i]}
                change={(v) =>
                  decorate(avatars.map((old, j) => (i === j ? v : old)))
                }
              />
              <label>
                {label}
                <input
                  required
                  name="player"
                  maxLength={20}
                  autoFocus={!i}
                  autoComplete="off"
                />
              </label>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
          <div className="bar">
            <button type="submit">Start match</button>
            <button
              type="button"
              onClick={() => {
                choose(undefined);
                warn("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      </section>
    );
  const choice = (mode: Mode) => (
    <button
      key={mode}
      onClick={() =>
        mode === "solo" || mode === "duo" ? choose(mode) : launch(mode, [])
      }
    >
      {titles[mode]}
      <span>{prompts[mode]}</span>
    </button>
  );
  return (
    <section className="demo-menu">
      <small>Play Devnet · No MetaMask needed</small>
      <div>
        {choice("solo")}
        {choice("duo")}
        {choice("watch")}
      </div>
      <small>Catch a cheating moderator</small>
      <div className="cheating-options">
        {choice("cheat")}
        {choice("wrongVillager")}
      </div>
      <p>
        Deposit mock CTSI through the Portal first. Local wallets then sign game
        actions automatically. Keep this tab open until settlement. Leaving
        discards your keys and can forfeit the stake.
      </p>
    </section>
  );
}
