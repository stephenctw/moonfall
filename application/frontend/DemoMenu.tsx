import { useChinese } from "./Language";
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
const zhModes: Record<Mode, [string, string]> = {
  solo: ["單人遊戲", "和電腦玩家一起玩"],
  duo: ["雙人同機", "兩人輪流操作"],
  watch: ["觀戰", "觀看電腦玩家對戰"],
  cheat: ["謊報狼人死亡", "村民看似立即獲勝"],
  wrongVillager: ["謊報另一名村民死亡", "狼人仍在場，村民繼續投票"],
};
export function DemoMenu({ launch }: { launch: Launch }) {
  const zh = useChinese();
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
          <small>{zh ? zhModes[setup][0] : titles[setup]}</small>
          <select
            aria-label="Table size"
            value={capacity}
            onChange={(e) => size(Number(e.target.value))}
          >
            <option value="6">
              {zh
                ? "經典六人局 · 每席 2,500 mCTSI"
                : "Classic · 6 seats · 2,500 mCTSI per seat"}
            </option>
            <option value="9">{zh ? "九人局 · 9 席" : "Pack · 9 seats"}</option>
          </select>
          {(setup === "solo"
            ? [zh ? "你的名字" : "Your name"]
            : zh
              ? ["玩家一", "玩家二"]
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
            <button type="submit">{zh ? "開始對局" : "Start match"}</button>
            <button
              type="button"
              onClick={() => {
                choose(undefined);
                warn("");
              }}
            >
              {zh ? "取消" : "Cancel"}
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
      {zh ? zhModes[mode][0] : titles[mode]}
      <span>{zh ? zhModes[mode][1] : prompts[mode]}</span>
    </button>
  );
  return (
    <section className="demo-menu">
      <small>
        {zh ? "本機遊戲 · 無需 MetaMask" : "Play Devnet · No MetaMask needed"}
      </small>
      <div>
        {choice("solo")}
        {choice("duo")}
        {choice("watch")}
      </div>
      <small>{zh ? "揪出作弊主持人" : "Catch a cheating moderator"}</small>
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
