import { translate } from "./messages";
import { rolesZh, phasesZh } from "./Language";
import { DemoBalance, DemoFunding, DemoPool } from "./DemoFunding";
import { PackTurn } from "./PackTurn";
import { CartesiCredit } from "./CartesiCredit";
import { useState } from "react";
import { DemoMenu, titles } from "./DemoMenu";
import { Report } from "./DemoReport";
import { Guide } from "./Guide";
import { PlayerNames } from "../../infrastructure/networking/players";
import { type Mode } from "./bots";
import { Deadline } from "./Deadline";

import { Ambience, Scene, Vision, actions, labels } from "./Scene";
import { Alerts } from "./Alerts";
import { role } from "./crypto";
import { Village } from "./Village";
import { DemoChat } from "./DemoChat";
import { Replay } from "./Review";
import { useDevnetMatch } from "./useDevnetMatch";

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
  const {
    progress,
    snapshot,
    now,
    chain,
    error,
    fail,
    busy,
    secret,
    unlock,
    target,
    pick,
    chat,
    g,
    zh,
    name,
    expired,
    discussing,
    who,
    farewell,
    closed,
    submit,
    options,
    humans,
  } = useDevnetMatch(mode, chosen, capacity);
  return (
    <PlayerNames.Provider value={snapshot?.names ?? {}}>
      <main className="demo">
        <header>
          <button className="back" onClick={leave}>
            {translate(zh, "← Back to lobby")}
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
                      {translate(
                        zh,
                        "Hear the village out before the votes come in.",
                      )}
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
                        {translate(zh, "Rematch")}
                      </button>
                    </>
                  ) : expired ? (
                    <p>{translate(zh, "Waiting for the timeout keeper…")}</p>
                  ) : discussing ? (
                    <>
                      <h2>
                        {translate(zh, "Discuss suspects · Vote in ")}
                        {g.vote_opens - now}
                        {translate(zh, "s")}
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
                        <p>{translate(zh, "Submitting move…")}</p>
                      ) : !secret && mode === "solo" ? (
                        <p>{translate(zh, "Reading your role…")}</p>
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
                            {translate(zh, "Show my role")}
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
                                    : translate(
                                        zh,
                                        "Submit Noop to pass without revealing your role.",
                                      )}
                              </p>
                              {options.length > 0 && (
                                <select
                                  aria-label="Target"
                                  value={target}
                                  onChange={(e) => pick(e.target.value)}
                                >
                                  <option value="">
                                    {translate(zh, "Choose a player")}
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
                                  ? translate(zh, "Cast public vote")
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
                              translate(zh, " eliminated")
                            : translate(zh, "Everyone survived")
                          : g.stage === "ballot" &&
                              ["night", "resolve"].includes(g.phase)
                            ? translate(zh, "Resolving the vote")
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
