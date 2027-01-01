import { useChinese, rolesZh, phasesZh } from "./Language";
import { DemoBalance, DemoFunding, DemoPool } from "./DemoFunding";
import { lastWords } from "../../infrastructure/networking/speech.mjs";
import { PackTurn } from "./PackTurn";
import { CartesiCredit } from "./CartesiCredit";
import { useEffect, useState } from "react";
import { DemoMenu, titles } from "./DemoMenu";
import { Report } from "./DemoReport";
import { Guide } from "./Guide";
import { PlayerNames } from "../../infrastructure/networking/players";
import {
  decision,
  humanSeats,
  practice,
  type Mode,
  type Snapshot,
} from "./bots";
import { Deadline } from "./Deadline";
import { consensus, inspect } from "../../infrastructure/cartesi/network";
import { rpc } from "../../infrastructure/wallet/client";

import { Ambience, Scene, Vision, actions, labels } from "./Scene";
import { Alerts } from "./Alerts";
import { role } from "./crypto";
import { Village } from "./Village";
import { DemoChat, useDiscussion } from "./DemoChat";
import { Replay } from "./Review";
import type { Game } from "./model";

const phases: Record<string, string> = {
  draw: "Drawing the moderator",
  deal: "Dealing encrypted roles",
  confirm: "Checking each role",
  night: "Night falls",
  resolve: "The moderator opens the orders",
  vote: "Village vote",
  check: "Checking for victory",
  audit: "Verifying the match",
  closed: "Final report",
};

function Match({
  mode,
  chosen,
  capacity,
  avatars,
  restart,
  leave,
}: {
  mode: Mode;
  chosen: string[];
  capacity: number;
  avatars: string[];
  restart: () => void;
  leave: () => void;
}) {
  const [progress, update] = useState("");
  const [session] = useState(() => practice(mode, chosen, update, capacity));
  const [snapshot, show] = useState<Snapshot>();
  const [now, tick] = useState(0);
  const [chain, status] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [secret, unlock] = useState("");
  const [target, pick] = useState("");
  const chat = useDiscussion(snapshot);
  const g = snapshot?.game;
  const zh = useChinese();
  const name = (p: string) => snapshot?.names[p] ?? p;
  const expired = !!g && now >= g.deadline;
  const discussing = g?.phase === "vote" && now < g.vote_opens;
  const who = g && !expired && !discussing ? decision(g, mode) : undefined;
  const farewell =
    g && lastWords(g).find((p: string) => humanSeats(g, mode).includes(p));
  const closed = g?.phase === "closed";
  useEffect(() => {
    if (!g || !snapshot || error) return;
    let active = true;
    async function poll(game: Game, current: Snapshot) {
      try {
        if (closed) {
          const message = await consensus(game);
          if (active) status(message);
        } else {
          const time = Number((await rpc.getBlock()).timestamp);
          if (!active) return;
          tick(time);
          if (time >= game.deadline && !busy && !progress) {
            const updated = await inspect(game.id, game);
            if (
              active &&
              (updated.turn !== game.turn || updated.phase !== game.phase)
            )
              show({ ...current, game: updated });
          }
        }
      } catch {
        if (active && closed) status("Consensus unavailable");
      }
    }
    const check = () => void poll(g, snapshot);
    check();
    const timer = setInterval(check, closed ? 10000 : 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [g, snapshot, closed, error, busy, progress]);
  useEffect(() => {
    let active = true;
    session
      .start()
      .then((s) => {
        if (active) show(s);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
      session.dispose();
    };
  }, [session]);
  useEffect(() => {
    if (
      discussing ||
      !snapshot ||
      closed ||
      expired ||
      who ||
      error ||
      chat.talking ||
      busy
    )
      return;
    const timer = setTimeout(
      () =>
        session
          .next(snapshot)
          .then(show)
          .catch((e) => fail(String(e))),
      farewell
        ? 15000
        : mode === "cheat" || mode === "wrongVillager"
          ? 850
          : 550,
    );
    return () => clearTimeout(timer);
  }, [
    session,
    snapshot,
    closed,
    expired,
    who,
    error,
    mode,
    discussing,
    chat.talking,
    busy,
  ]);
  useEffect(() => {
    if (mode !== "solo" || !g || !who || secret) return;
    let active = true;
    role(g, who)
      .then((value) => {
        if (active) unlock(value);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [mode, g, who, secret]);

  async function submit(value?: string) {
    if (!snapshot || busy) return;
    wait(true);
    if (mode === "duo") unlock("");
    pick("");
    try {
      show(await session.next(snapshot, value));
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  const options =
    g && who && secret
      ? g.phase === "vote"
        ? g.candidates
        : g.capacity !== 9 && actions[secret]
          ? g.alive.filter((p) => p !== who)
          : []
      : [];
  const humans = g ? humanSeats(g, mode) : [];
  return (
    <PlayerNames.Provider value={snapshot?.names ?? {}}>
      <main className="demo">
        <header>
          <button className="back" onClick={leave}>
            {zh ? "← 返回大廳" : "← Back to lobby"}
          </button>
          {g?.capacity === 9 && <Guide demo pack />}
          <Ambience />
          <div className="brand-stack">
            <small>Anvil · Local mCTSI</small>
            <CartesiCredit />
          </div>
        </header>
        <DemoBalance game={g} humans={humans} names={snapshot?.names ?? {}} />
        {error ? (
          <article>
            <p role="alert">{error}</p>
            <button onClick={restart}>Retry</button>
          </article>
        ) : !g ? (
          <article role="status">
            {progress || "Checking local Anvil wallets…"}
          </article>
        ) : (
          <>
            <small role="status">
              {progress ||
                g.id +
                  " · " +
                  snapshot!.inputs.length +
                  " InputBox transactions"}
            </small>
            {closed ? (
              <p>{chain || "Checking Dave finality…"}</p>
            ) : (
              now > 0 && <Deadline g={g} who={who ?? ""} now={now} />
            )}
            <Scene g={g} />
            {humans.length > 0 && (
              <Alerts room={who ? g : undefined} now={now} />
            )}
            <div className="layout">
              <Village
                g={g}
                who={who ?? (mode === "solo" ? humans[0] : "")}
                options={options}
                target={target}
                pick={pick}
                avatars={Object.fromEntries(
                  humans.map((p, i) => [p, avatars[i]]),
                )}
                labels={labels}
              />
              <div className="demo-board">
                <article id="turn-controls" key={g.phase}>
                  <small>
                    {g.round
                      ? zh
                        ? "第 " + g.round + " 回合 · "
                        : "Round " + g.round + " · "
                      : ""}
                    {g.stage === "ballot" &&
                    ["night", "resolve"].includes(g.phase)
                      ? zh
                        ? "投票結算 · " + name(g.victim) + " 被放逐"
                        : "Ballot response · " + name(g.victim) + " voted out"
                      : (zh ? phasesZh : phases)[g.phase]}
                  </small>
                  {chat.talking && !who && (
                    <p>
                      {zh
                        ? "投票前，先聽聽大家的意見。"
                        : "Hear the village out before the votes come in."}
                    </p>
                  )}
                  {closed ? (
                    <>
                      <Report g={g} busy={busy} challenge={() => submit()} />
                      <button
                        disabled={busy}
                        className="quiet"
                        onClick={restart}
                      >
                        {zh ? "再玩一局" : "Rematch"}
                      </button>
                    </>
                  ) : expired ? (
                    <p>
                      {zh ? "等待處理逾時…" : "Waiting for the timeout keeper…"}
                    </p>
                  ) : discussing ? (
                    <>
                      <h2>
                        {zh
                          ? "討論嫌疑人 · 距離投票還有 "
                          : "Discuss suspects · Vote in "}
                        {g.vote_opens - now}
                        {zh ? " 秒" : "s"}
                      </h2>
                      {mode === "solo" &&
                        secret === "S" &&
                        g.alive.includes(humans[0]) && (
                          <Vision g={g} who={humans[0]} />
                        )}
                    </>
                  ) : who ? (
                    <>
                      <h2>
                        {mode === "duo"
                          ? "Player " + (humans.indexOf(who) + 1) + " · "
                          : ""}
                        {zh ? "輪到" + name(who) : name(who) + "’s turn"}
                      </h2>
                      {busy ? (
                        <p>{zh ? "送出行動中…" : "Submitting move…"}</p>
                      ) : !secret && mode === "solo" ? (
                        <p>{zh ? "正在讀取身分…" : "Reading your role…"}</p>
                      ) : !secret ? (
                        <>
                          <p>
                            {zh
                              ? "請先將裝置交給 " + name(who) + " 再查看身分。"
                              : "Pass the device to " +
                                name(who) +
                                " before opening the role."}
                          </p>
                          <button
                            disabled={busy}
                            onClick={() =>
                              role(g, who)
                                .then(unlock)
                                .catch((e) => fail(String(e)))
                            }
                          >
                            {zh ? "查看我的身分" : "Show my role"}
                          </button>
                        </>
                      ) : (
                        <>
                          <strong>{(zh ? rolesZh : labels)[secret]}</strong>
                          {secret === "S" && <Vision g={g} who={who} />}
                          {g.capacity === 9 && g.phase === "night" ? (
                            <PackTurn
                              key={g.turn + who}
                              g={g}
                              who={who}
                              busy={busy}
                              submit={submit}
                            />
                          ) : (
                            <>
                              <p>
                                {g.phase === "vote"
                                  ? zh
                                    ? "誰是狼人？投票結果會公開。"
                                    : g.capacity === 9
                                      ? "Which player is a wolf? Your vote is public."
                                      : "Who is the wolf? Your vote is public."
                                  : actions[secret]
                                    ? zh
                                      ? "選擇另一名存活玩家進行襲擊。"
                                      : actions[secret] +
                                        " · Choose another living player."
                                    : zh
                                      ? "送出 Noop 以隱藏身分並跳過行動。"
                                      : "Submit Noop to pass without revealing your role."}
                              </p>
                              {options.length > 0 && (
                                <select
                                  aria-label="Target"
                                  value={target}
                                  onChange={(e) => pick(e.target.value)}
                                >
                                  <option value="">
                                    {zh ? "選擇玩家" : "Choose a player"}
                                  </option>
                                  {options.map((p) => (
                                    <option key={p} value={p}>
                                      {name(p)}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <button
                                disabled={busy || (!!options.length && !target)}
                                onClick={() => submit(target)}
                              >
                                {g.phase === "vote"
                                  ? zh
                                    ? "公開投票"
                                    : "Cast public vote"
                                  : zh && actions[secret]
                                    ? "襲擊"
                                    : (actions[secret] ?? "Noop")}
                              </button>
                            </>
                          )}{" "}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <h2 aria-live="polite">
                        {g.phase === "check"
                          ? g.victim
                            ? g.fallen.map(name).join(", ") +
                              (zh ? " 出局" : " eliminated")
                            : zh
                              ? "全員生還"
                              : "Everyone survived"
                          : g.stage === "ballot" &&
                              ["night", "resolve"].includes(g.phase)
                            ? zh
                              ? "投票結算中"
                              : "Resolving the vote"
                            : (zh ? phasesZh : phases)[g.phase]}
                      </h2>
                      {farewell ? (
                        <p>{name(farewell)} · Give your last words in chat.</p>
                      ) : mode === "wrongVillager" ? (
                        <p>
                          The moderator substitutes another villager on the
                          first night. The game continues until replay checks
                          the original order.
                        </p>
                      ) : mode === "cheat" ? (
                        <p>
                          The moderator names the wolf as the first victim.
                          Replay checks the apparent village win.
                        </p>
                      ) : (
                        <p>
                          {humans.length && g.moderator
                            ? "Human seats · " + humans.map(name).join(", ")
                            : titles[mode]}{" "}
                          · Computer players are taking their turns.
                        </p>
                      )}
                    </>
                  )}
                </article>
                <DemoChat
                  chat={chat}
                  moderator={g.moderator}
                  who={
                    farewell
                      ? farewell
                      : discussing
                        ? humans.find((p) => g.alive.includes(p))
                        : g.phase === "vote" && secret && !busy
                          ? who
                          : undefined
                  }
                />
              </div>
            </div>
            <Replay g={g} snapshot={snapshot} chain={chain} />
          </>
        )}
      </main>
    </PlayerNames.Provider>
  );
}

export default function Devnet({
  lobby: Lobby,
}: {
  lobby: React.ComponentType<{
    menu?: React.ReactNode;
    pool?: React.ReactNode;
  }>;
}) {
  const [match, setMatch] = useState<{
    mode: Mode;
    names: string[];
    avatars: string[];
    capacity: number;
  }>();
  const [playing, play] = useState(false);
  function leave() {
    play(false);
    setMatch(undefined);
  }
  if (match && !playing)
    return (
      <DemoFunding
        capacity={match.capacity}
        leave={leave}
        start={() => play(true)}
      />
    );
  if (match)
    return (
      <Match
        mode={match.mode}
        avatars={match.avatars}
        chosen={match.names}
        capacity={match.capacity}
        restart={() => play(false)}
        leave={leave}
      />
    );
  return (
    <Lobby
      pool={<DemoPool />}
      menu={
        <DemoMenu
          launch={(mode, names, capacity = 6, avatars = []) =>
            setMatch({ mode, names, capacity, avatars })
          }
        />
      }
    />
  );
}
