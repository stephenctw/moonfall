import { useChinese, rolesZh, phasesZh } from "./Language";
import {
  discussionEnds,
  speaker,
} from "../../infrastructure/networking/speech.mjs";
import { StakePreview } from "./StakePreview";
import { Earnings } from "./Earnings";
import { Replay } from "./Review";
import { Village, Icon } from "./Village";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { Backup } from "./Backup";
import { Deadline } from "./Deadline";
import { Controls } from "./Controls";
import { Chat } from "../../infrastructure/networking/Chat";
import { useEffect, useState } from "react";
import { type Game, type Lobby } from "./model";
import { sessionFor } from "../../infrastructure/sessions/signers";
import { usePlayerName } from "../../infrastructure/networking/players";
import { consensus } from "../../infrastructure/cartesi/network";
import { Scene, labels, Vision, actions } from "./Scene";
import { preview } from "../economy";
import { hasSeat, role } from "./crypto";

const titles: Record<string, string> = {
  lobby: "Register your seat",
  draw: "Draw the moderator",
  deal: "Deal the roles",
  confirm: "Check your role",
  night: "Night falls",
  resolve: "Resolve night orders",
  vote: "Village vote",
  check: "Check for victory",
  audit: "Verify the match",
  closed: "Match archive",
};
export function Table({
  rate,
  reserve,
  avatars,
  watch,
  withdrawal,
  blocked,
  now,
  g,
  who,
  play,
  busy,
}: {
  rate: number;
  reserve: number;
  avatars?: Record<string, string>;
  watch: boolean;
  withdrawal?: Lobby["withdrawals"][string][number];
  blocked: boolean;
  now: number;
  g: Game;
  who: string;
  play: (
    a: string,
    v?: unknown,
    optIn?: boolean,
    password?: string,
  ) => Promise<boolean>;
  busy: boolean;
}) {
  const zh = useChinese();
  const name = usePlayerName();
  const [secret, set] = useState(""),
    [choice, choose] = useState({ turn: g.turn, player: "" }),
    [chain, status] = useState("");
  const target = choice.turn === g.turn ? choice.player : "";
  const pick = (player: string) => choose({ turn: g.turn, player });
  const [keyVersion, reload] = useState(0);
  const floor = speaker(g);
  const cost = app ? Math.max(reserve, g.fee) : g.fee;
  const remaining = g.deadline - now;
  const inGrace = now >= g.due && remaining > 0;
  const mod = !!who && g.moderator === who,
    alive = g.alive.includes(who),
    member = !!g.keys[who],
    closed = g.phase === "closed";
  useEffect(() => {
    let active = true;
    set("");
    if (!closed && g.roles[who])
      role(g, who)
        .then((r) => {
          if (active) set(r);
        })
        .catch((e) => {
          if (active) set(String(e));
        });
    return () => {
      active = false;
    };
  }, [g.turn, keyVersion]);
  useEffect(() => {
    if (!closed || !app) return;
    const poll = () =>
      consensus(g)
        .then(status)
        .catch(() => status("Consensus unavailable"));
    poll();
    const timer = setInterval(poll, 5000);
    return () => clearInterval(timer);
  }, [closed]);
  useEffect(() => {
    if (!mod || closed || !app) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [mod, closed]);
  const missing = member && !closed && !hasSeat(g, who);
  const options =
    missing || remaining <= 0 || now < g.vote_opens
      ? []
      : g.phase === "vote" && g.pending.includes(who)
        ? g.candidates
        : g.capacity !== 9 &&
            g.phase === "night" &&
            alive &&
            !g.moves[who] &&
            actions[secret]
          ? g.alive.filter((p) => p !== who)
          : [];
  const fees = g.stake > 0 && !closed && (
    <StakePreview capacity={g.capacity} stake={g.stake} cost={cost} />
  );
  return (
    <>
      <Scene g={g} />
      {!closed && (
        <nav className="table-nav" aria-label="Table shortcuts">
          <a href="#village">{zh ? "村莊" : "Village"}</a>
          <a href="#turn-controls">
            {member ? (zh ? "我的回合" : "My turn") : zh ? "牌桌" : "Table"}
          </a>
          {member && <a href="#chat">{zh ? "聊天" : "Chat"}</a>}
          <a href="#match-history">{zh ? "重播" : "Replay"}</a>
        </nav>
      )}
      {watch && !closed && (
        <section className="journey">
          <h2>{zh ? "即時觀戰" : "Live spectator view"}</h2>
          <p>
            {g.alive.length} {zh ? "存活" : "alive"} ·{" "}
            {Object.keys(g.votes).length} {zh ? "公開投票" : "public votes"} ·{" "}
            {zh ? "回合" : "Round"} {g.round}
          </p>
          {g.phase === "vote" &&
            Object.entries(g.votes).map(([p, v]) => (
              <div key={p}>
                {name(p)} → {name(v)}
              </div>
            ))}
          <p aria-live="polite">
            {g.history
              .filter(
                (e) =>
                  e.action === "kill" || e.action === "vote" || e.eliminated,
              )
              .slice(-4)
              .map((e) =>
                e.eliminated
                  ? (zh ? "出局 · " : "Eliminated · ") + name(e.eliminated)
                  : e.action === "vote"
                    ? name(e.actor) +
                      (zh ? " 投給 " : " voted for ") +
                      name(String(e.value))
                    : zh
                      ? "主持人已發佈報告"
                      : "Moderator delivered a report",
              )
              .join(" • ")}
          </p>
          {!!g.fallen.length && <p>Fallen · {g.fallen.map(name).join(", ")}</p>}
        </section>
      )}
      {g.phase === "vote" && g.vote_opens > now && (
        <p className="journey" role="status">
          {floor ? (
            <>
              {floor.actor === who
                ? "Your speaking turn"
                : name(floor.actor) + " has the floor"}{" "}
              · {Math.max(0, floor.until - Math.floor(Date.now() / 1000))}s ·
              Next up {floor.next ? name(floor.next) : "open discussion"}
            </>
          ) : (
            "Open discussion · All living players may speak"
          )}
        </p>
      )}
      <div className={"phase " + g.phase}>
        <small>
          <Icon id={g.phase === "vote" ? "sun" : "moon"} /> {g.id} / Round{" "}
          {g.round} / Turn {g.turn}
        </small>
        <h1>
          {g.stage === "ballot" && ["night", "resolve"].includes(g.phase)
            ? "Ballot response · " + name(g.victim) + " voted out"
            : (zh ? phasesZh : titles)[g.phase]}
        </h1>
      </div>
      {g.phase === "audit" && g.interruption.missing && (
        <p>
          {zh ? (
            "遊戲中斷，主持人須公開驗證證據，否則押金將被沒收。"
          ) : (
            <>
              Play stopped during {g.interruption.missing}. The moderator must
              publish the evidence for review before settlement or forfeit the
              bond.
            </>
          )}
        </p>
      )}
      {!g.moderator && !closed && (
        <p>
          {g.phase === "lobby"
            ? zh
              ? "報名截止時若人數不足，已報名的玩家將全額退回押金，不收平台費。已支付的鏈上手續費無法退還。"
              : "If registration expires before the table fills, registered seats get their full stakes back without a host fee. Gas already spent is not refunded."
            : zh
              ? "所有座位共同抽選主持人。請公開你的抽籤資料。"
              : "Everyone stakes the same amount. All seats contribute to the moderator draw. Open your contribution when the room fills."}
        </p>
      )}
      {g.phase === "vote" && (
        <p>
          {g.candidates.length < g.alive.length &&
            "Runoff · Only tied candidates are eligible. "}
          {zh ? "投票公開，送出後無法修改。" : "Votes are public and final."}
        </p>
      )}
      {g.phase === "check" && (
        <p role="status">
          {g.fallen.length
            ? g.fallen.map(name).join(", ") + " eliminated"
            : "Peaceful night · Everyone survived"}
        </p>
      )}
      {!closed && <Deadline g={g} who={who} now={now} />}
      {!closed && (
        <div className="clock-notes">
          {!!g.pending.length && (
            <p>Waiting for {g.pending.map(name).join(", ")}</p>
          )}
          {g.capped ? (
            <p>
              Round limit applies.{" "}
              {g.at_risk[who]
                ? "Potential penalty · " + g.at_risk[who] + " " + unit
                : "No absence penalty for this seat."}
            </p>
          ) : (
            g.pending.includes(who) && (
              <p>
                {inGrace
                  ? "Act now."
                  : "The final 30 seconds are a grace period."}{" "}
                {g.at_risk[who]
                  ? "Potential penalty · " + g.at_risk[who] + " " + unit
                  : "No deposit currently at risk."}
              </p>
            )
          )}
          {app && (
            <p>
              Block time decides acceptance. Anyone can submit an expired turn.
            </p>
          )}
        </div>
      )}

      {g.phase === "lobby" && !member && blocked && (
        <aside>
          Registration paused. Check your reserved wallet, available funds, fee
          margin and node sync.
        </aside>
      )}
      {g.phase === "lobby" && fees}
      <div className="layout play">
        <Village
          {...{
            g,
            who,
            options: busy ? [] : options,
            target,
            pick,
            labels,
            avatars,
          }}
        />
        <div className="side">
          <article id="turn-controls" tabIndex={-1}>
            <small>
              {closed
                ? g.result.status
                : member
                  ? zh
                    ? "你的座位"
                    : "Your seat"
                  : zh
                    ? "觀戰中"
                    : "Spectating"}
            </small>
            <h2>
              {mod
                ? zh
                  ? "主持人"
                  : "Moderator"
                : (zh ? rolesZh : labels)[g.result.roles?.[who] || secret] ||
                  secret ||
                  (who ? name(who) : "Public table")}
            </h2>
            {!closed && member && (
              <p className="objective">
                {mod
                  ? zh
                    ? "請保持房間開啟。瀏覽器會自動處理發牌、夜間行動、勝負判定與最終驗證。"
                    : "Keep this room open. Your browser handles the deal, night orders, victory checks and final audit."
                  : secret === "W"
                    ? g.capacity === 9
                      ? zh
                        ? "淘汰全部平民或全部神職。"
                        : "Eliminate all ordinary villagers or all special roles."
                      : zh
                        ? "狼人數量達到好人人數即可獲勝。"
                        : "Reach parity with the villagers to win."
                    : secret === "V"
                      ? zh
                        ? "找出並放逐所有狼人。"
                        : "Find and vote out every wolf."
                      : ""}
              </p>
            )}
            {mod && !closed && member && (
              <section aria-label="Moderator dashboard">
                <strong>
                  {missing
                    ? "Automation paused"
                    : !app
                      ? "Automatic moderation"
                      : sessionFor(g, who)
                        ? zh
                          ? "此局已開啟自動簽署"
                          : "Auto-sign on for this game"
                        : zh
                          ? "在 MetaMask 中逐筆確認"
                          : "Approve each action in MetaMask"}
                </strong>
                <p>
                  {g.alive.length} players alive ·{" "}
                  {
                    g.history.filter(
                      (e) =>
                        e.actor === who &&
                        ["deal", "kill", "check"].includes(e.action),
                    ).length
                  }{" "}
                  moderator actions accepted
                </p>
                {g.stake > 0 && (
                  <p>
                    Verified return ·{" "}
                    {g.stake + preview(g.capacity, g.stake, 0).moderator} {unit}{" "}
                    before gas
                  </p>
                )}
                <p>
                  {zh
                    ? "最終驗證會公開本局的證據金鑰及所有身分。"
                    : "The final audit publishes the one-game evidence key and reveals all roles."}
                </p>
              </section>
            )}
            {secret === "S" && <Vision g={g} who={who} />}
            {missing ? (
              <aside role="alert">
                {zh
                  ? "找不到座位金鑰。請用相同錢包還原備份。倒數仍在繼續。"
                  : (mod ? "Moderator seat key missing. " : "") +
                    "Restore your encrypted backup below with the same wallet. The clock keeps running."}
                <button
                  type="button"
                  onClick={() => {
                    const panel =
                      document.querySelector<HTMLDetailsElement>(
                        "#seat-backup",
                      );
                    if (panel) {
                      panel.open = true;
                      panel.querySelector("input")?.focus();
                    }
                  }}
                >
                  {zh ? "還原座位" : "Restore this seat"}
                </button>
              </aside>
            ) : (
              <fieldset disabled={busy}>
                {watch ? (
                  <p>
                    {zh ? "僅觀看公開行動" : "Watching public actions only"}
                  </p>
                ) : (
                  <Controls
                    {...{
                      g,
                      who,
                      play,
                      busy,
                      blocked,
                      now,
                      secret,
                      chain,
                      target,
                      pick,
                      options,
                    }}
                  />
                )}
              </fieldset>
            )}
          </article>
          {member && (!closed || (now > 0 && now < discussionEnds(g))) && (
            <Chat key={g.id + who} game={g} who={who} now={now} />
          )}
          {g.phase !== "lobby" && fees && (
            <details>
              <summary>
                Stake and fees · {g.stake} {unit}
              </summary>
              {fees}
            </details>
          )}
          {app &&
            member &&
            !closed &&
            (g.sessions?.[who] ? (
              <div>
                <p>
                  {sessionFor(g, who)
                    ? zh
                      ? "此局已開啟自動簽署"
                      : "Auto-sign on for this game"
                    : "Manual signing · session still registered"}
                </p>
                <button disabled={busy} onClick={() => play("revoke")}>
                  Revoke auto-sign in MetaMask
                </button>
              </div>
            ) : (
              <p>Manual signing · MetaMask</p>
            ))}
          {app && member && !closed && (
            <p>
              Save an encrypted seat backup now. Missing a key can cost your
              stake.
            </p>
          )}
          {member && !closed && (
            <Backup
              key={who}
              g={g}
              who={who}
              restored={() => reload((v) => v + 1)}
            />
          )}
        </div>
      </div>
      {closed && (
        <article className="replay">
          <h2>Settlement</h2>
          {member && <Earnings {...{ g, who, rate }} />}
          <p>
            {g.result.missing === "lobby"
              ? zh
                ? "報名未滿。已報名的座位全額退回押金，平台費為零。"
                : "Registration expired before the room filled. Full stakes returned. Host fee · 0."
              : g.result.timeout
                ? (g.result.timeout === "round"
                    ? "Round limit"
                    : "Turn timeout") +
                  " during " +
                  g.result.missing +
                  " · " +
                  (g.result.pending?.map(name).join(", ") ||
                    "No required seats")
                : g.result.status === "incomplete"
                  ? "No winner. Each seat receives its stake less the 4% host fee."
                  : "Returns include the original deposit where applicable."}
          </p>
          {Object.entries(g.result.waived || {}).map(([p, reason]) => (
            <p key={p}>
              Absence waived · {name(p)} · {reason}
            </p>
          ))}
          {Object.entries(g.result.payouts).map(([p, amount]) => (
            <div className="bar" key={p}>
              <span>{p === "deployer" ? "Server operator" : name(p)}</span>
              <span>
                {g.result.penalties?.[p]
                  ? "Penalty −" + g.result.penalties[p] + " · "
                  : ""}
                {amount} {unit}
              </span>
            </div>
          ))}
        </article>
      )}

      <Replay g={g} chain={chain} withdrawal={withdrawal} />
    </>
  );
}
