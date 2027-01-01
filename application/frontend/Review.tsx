import { useChinese, rolesZh } from "./Language";
import { inspect } from "../../infrastructure/cartesi/network";
import { remote } from "../../infrastructure/deployment/deployment";
import { ReplayLink, sharedPosition } from "./ReplayLink";
import { labels } from "./Scene";
import {
  app,
  chain as network,
} from "../../infrastructure/deployment/deployment";
import { Pipeline } from "./Pipeline";
import { useState, useEffect } from "react";
import { usePlayerName } from "../../infrastructure/networking/players";
import type { Game, Lobby } from "./model";
import type { Snapshot } from "./bots";

type Props = {
  withdrawal?: Lobby["withdrawals"][string][number];
  g: Game;
  snapshot?: Snapshot;
  chain?: string;
};
type Event = Game["history"][number];
const seatActions: Record<string, string> = {
  join: "Joined",
  draw: "Entered draw",
  deal: "Dealt roles",
  confirm: "Confirmed role",
  move: "Order sent",
  kill: "Resolved orders",
  vote: "Voted",
  check: "Checked victory",
  timeout: "Timeout",
};

function casualties(e: Event): string[] {
  if (e.action !== "kill") return [];
  return typeof e.value === "string"
    ? [e.value]
    : Array.isArray(e.value)
      ? e.value
      : ((e.value as { fallen?: string[] }).fallen ?? []);
}
function summary(e: Event, name: (address: string) => string, zh: boolean) {
  const actor =
    e.actor === "0x" + "0".repeat(40) ? "Practice timer" : name(e.actor);
  if (zh) {
    const actions: Record<string, string> = {
      join: "報名",
      draw: "公開抽籤資料",
      deal: "發送加密身分",
      confirm: "確認身分",
      move: "送出加密行動",
      check: e.value === "finish" ? "請求最終驗證" : "遊戲繼續",
      vote: "投給 " + name(String(e.value)),
      kill:
        typeof e.value === "string"
          ? "公佈受害者 " + name(e.value)
          : !Array.isArray(e.value) && !("fallen" in (e.value as object))
            ? "發送私人報告"
            : "出局 · " + (casualties(e).map(name).join("、") || "無人"),
      timeout: "逾時",
    };
    return actor + " · " + (actions[e.action] ?? e.action);
  }
  const detail: Record<string, string> = {
    join: "registered",
    draw: "opened a draw commitment",
    deal: "dealt encrypted roles",
    confirm: "confirmed a role",
    move: "submitted an encrypted order",
    check:
      e.value === "finish" ? "Requested final verification" : "Play continues",
    vote: "voted for " + name(String(e.value)),
    kill:
      e.action === "kill" && typeof e.value !== "string"
        ? !Array.isArray(e.value) && !("fallen" in (e.value as object))
          ? "Delivered private reports"
          : "Casualties · " + (casualties(e).map(name).join(", ") || "None")
        : "Moderator announced " + name(String(e.value)) + " as the victim",
  };
  return actor + " · " + (detail[e.action] ?? e.action);
}

function redact(key: string, value: unknown) {
  if (["evidence", "replay"].includes(key)) return "[withheld]";
  if (
    value &&
    typeof value === "object" &&
    "action" in value &&
    "value" in value &&
    (value.action === "audit" || value.action === "reveal")
  )
    return { ...value, value: "[one-game key withheld]" };
  return value;
}
function Inspector({ g, snapshot, chain, withdrawal }: Props) {
  const [open, expand] = useState(false);
  const [tab, select] = useState("Inputs");
  const { history, ...state } = g;
  const sections: Record<string, unknown> = {
    Inputs: snapshot?.inputs ?? history,
    State: state,
    Outputs: snapshot?.outputs ?? g.result,
    Disputes: {
      verification: g.result.status,
      violations: g.result.violations,
      challengers: g.challenges,
      consensus: chain || "Pending",
    },
  };
  return (
    <details
      className="inspector"
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>Developer console</summary>
      {app && open && <Pipeline g={g} chain={chain} withdrawal={withdrawal} />}
      <p>
        {snapshot
          ? "Anvil transactions and Cartesi notices in InputBox order."
          : "Gameplay history and current room state. Outputs show the game result."}{" "}
        One-game keys are hidden.
      </p>
      <div className="bar">
        {Object.keys(sections).map((k) => (
          <button
            key={k}
            className={tab === k ? "" : "quiet"}
            aria-pressed={tab === k}
            onClick={() => select(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <pre tabIndex={0}>{JSON.stringify(sections[tab], redact, 2)}</pre>
      <div className="bar">
        {["game", "registry", "replay", "rewards"].map((file) => (
          <a
            key={file}
            target="_blank"
            rel="noreferrer"
            href={
              "https://github.com/stephenctw/moonfall/blob/main/application/backend/" +
              file +
              ".py"
            }
          >
            {file}.py ↗
          </a>
        ))}
      </div>
    </details>
  );
}
function AuditWalkthrough({
  g,
  conflict,
  go,
}: {
  g: Game;
  conflict: number;
  go: (position: number) => void;
}) {
  const name = usePlayerName();
  const [step, focus] = useState(0);
  const fault = g.result.violations?.find((v) => v.reason === "Wrong victim");
  const target = fault?.expected;
  const hunt = g.history.findIndex(
    (e, i) =>
      e.action === "move" &&
      g.result.roles?.[e.actor] === "W" &&
      i < conflict &&
      e.turn === g.history[conflict].turn - 1,
  );
  const stages = [
    ...(target && conflict >= 0
      ? [
          {
            title: "Encrypted hunt",
            text:
              "The wolf selected " +
              name(target) +
              ". This choice stayed private until audit.",
            position: hunt >= 0 ? hunt + 1 : conflict,
          },
          {
            title: "Public announcement",
            text:
              "The moderator named " +
              name(fault!.actual!) +
              ". Compare the two highlighted seats.",
            position: conflict + 1,
          },
        ]
      : []),
    {
      title: "Replay",
      text:
        "Cartesi checked " +
        g.history.length +
        " game events. " +
        (g.result.violations?.map((v) => v.reason).join(", ") ||
          g.result.status) +
        ".",
      position: g.history.length,
    },
    {
      title: "Distribution",
      text:
        "Returned " +
        Object.values(g.result.payouts).reduce((a, b) => a + b, 0) +
        " CTSI including " +
        (g.result.payouts.deployer ?? 0) +
        " for the host. Moderator penalty " +
        (g.result.penalties?.[g.moderator] ?? 0) +
        " CTSI.",
      position: g.history.length,
    },
  ];
  function select(next: number) {
    focus(next);
    go(stages[next].position);
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) select(0);
      }}
    >
      <summary>Walk through the audit</summary>
      <ol className="audit-trail">
        {stages.map((s, i) => (
          <li key={s.title} className={step === i ? "current" : ""}>
            <button
              className="quiet"
              aria-pressed={step === i}
              onClick={() => select(i)}
            >
              {s.title}
            </button>
            {step === i && <span aria-live="polite">{s.text}</span>}
          </li>
        ))}
      </ol>
      <div className="bar">
        <button disabled={!step} onClick={() => select(step - 1)}>
          Back one step
        </button>
        <button onClick={() => select((step + 1) % stages.length)}>
          {step + 1 === stages.length
            ? "Restart walkthrough"
            : "Continue walkthrough"}
        </button>
      </div>
    </details>
  );
}
function ExportMatch({ g }: { g: Game }) {
  const zh = useChinese();
  const [result, report] = useState("");
  const [checking, wait] = useState(false);
  function transcript() {
    const { pending, at_risk, sessions, replay, ...game } = g;
    return (
      replay ?? JSON.stringify(game, (k, v) => (k === "now" ? undefined : v))
    );
  }
  async function verify() {
    wait(true);
    report("");
    try {
      const raw = transcript();
      if (remote) {
        const fresh = await inspect(g.id);
        if (!fresh.replay || fresh.replay !== raw) throw Error();
        report(
          zh
            ? "已重新讀取並比對節點的結算紀錄與摘要。完整規則驗證請執行下方指令。"
            : "Transcript matches the freshly fetched node notice and digest. Run the command below for full rules verification.",
        );
      } else {
        const response = await fetch("/verify-match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: raw,
          signal: AbortSignal.timeout(18000),
        });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (
          data.room !== g.id ||
          data.status !== g.result.status ||
          data.events !== g.history.length
        )
          throw Error();
        report(
          (zh ? "本機重播與派彩一致" : "Local replay and payouts agree") +
            " · " +
            data.status +
            " · SHA-256 " +
            data.sha256,
        );
      }
    } catch {
      report(
        zh
          ? "無法確認結果。請下載紀錄並使用下方指令。"
          : "Could not confirm the result. Download the transcript and run the command below.",
      );
    } finally {
      wait(false);
    }
  }
  function save() {
    const raw = transcript();
    const url = URL.createObjectURL(
      new Blob([raw], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = g.id + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return (
    <details>
      <summary>{zh ? "獨立驗證" : "Verify independently"}</summary>
      <button disabled={checking} onClick={verify}>
        {checking
          ? zh
            ? "驗證中…"
            : "Checking…"
          : remote
            ? zh
              ? "重新比對結算摘要"
              : "Recheck notice digest"
            : zh
              ? "在本機驗證規則與派彩"
              : "Run local replay"}
      </button>
      <p role="status" style={{ overflowWrap: "anywhere" }}>
        {result}
      </p>
      <p>
        This completed transcript includes public one-game audit evidence. Keep
        the original bytes for digest comparison.
      </p>
      <button onClick={save}>
        {zh ? "下載對局紀錄" : "Download transcript"}
      </button>
      <p>{zh ? "在 Moonfall 專案中執行" : "Run in the Moonfall repository"}</p>
      <code>./start verify-match {g.id}.json</code>
      <p>
        Replay checks game rules and payouts. An in-game challenge reruns those
        checks. Dave resolves conflicting validator commitments to the rollup
        computation. L1 finality is separate.
      </p>
      <p>
        Rehearse a real conflict on a fresh local devnet with{" "}
        <code>./start devnet --test-dispute</code>. The test checks the honest
        commitment and attempts both the original and altered proof data.
      </p>
    </details>
  );
}
function Activity({ g, chain, withdrawal }: Props) {
  const [open, set] = useState(false);
  return (
    <>
      {open ? (
        <Pipeline g={g} chain={chain} withdrawal={withdrawal} />
      ) : (
        <button className="quiet" onClick={() => set(true)}>
          Trace an InputBox receipt
        </button>
      )}
      <a href="#match-history">Explore replay</a>
    </>
  );
}
function revealed(g: Game, index: number, name: (p: string) => string) {
  const raw = g.result.orders?.[index];
  if (g.phase !== "closed" || raw === undefined) return "";
  const actor = g.history[index].actor;
  const role = g.result.roles?.[actor] ?? "?";
  if (raw === "-") return "Noop";
  if (raw === "+") return "Use antidote";
  const target = Object.keys(g.keys).filter((p) => p !== g.moderator)[
    Number(raw)
  ];
  if (!/^[0-7]$/.test(raw) || !target) return "Invalid order";
  const verb: Record<string, string> = {
    W: "Hunt",
    S: "Inspect",
    C: "Poison",
    H: "Shoot",
  };
  return (verb[role] ?? "Invalid target") + " · " + name(target);
}

export function Replay(props: Props) {
  const zh = useChinese();
  const name = usePlayerName();
  const { g } = props;
  const [cursor, seek] = useState<number | undefined>(() => sharedPosition(g)),
    [playing, play] = useState(false);
  useEffect(() => {
    if (sharedPosition(g))
      document
        .getElementById("match-history")
        ?.scrollIntoView({ block: "center" });
  }, [g.id]);
  const end = g.history.length;
  const position = Math.min(cursor ?? end, end);
  const events = g.history.slice(0, position);
  const event = events.at(-1);
  useEffect(() => {
    if (!playing) return;
    if (position >= end) {
      play(false);
      return;
    }
    const t = setTimeout(() => seek(position + 1), 700);
    return () => clearTimeout(t);
  }, [playing, position, end]);
  if (!event) return null;
  const jumped = g.result.violations?.find((v) => v.reason === "Wrong victim");
  const conflict = jumped
    ? g.history.findIndex((e) => e.action === "kill" && e.turn === jumped.turn)
    : -1;
  const go = (step: number) => {
    play(false);
    seek(step);
  };
  return (
    <>
      {app && (
        <details className="activity">
          <summary>
            Blockchain activity · {g.history.length + (g.result.status ? 1 : 0)}{" "}
            match events · {g.result.status || "In play"}
          </summary>
          <p>L1 · {network.name} · L2 · Cartesi Rollups</p>
          <p>
            Latest L2 state · Turn {g.turn} · Replay{" "}
            {g.result.status || "pending"} ·{" "}
            {props.chain || "Awaiting settlement"}
          </p>
          <Activity {...props} />
        </details>
      )}
      {g.phase === "closed" && (
        <>
          <ExportMatch key={g.id} g={g} />
          <Ballots g={g} go={go} />
        </>
      )}
      {g.phase === "closed" && g.result.roles && (
        <article>
          <h2>{zh ? "身分及行動揭曉" : "Roles and revealed actions"}</h2>
          <AuditWalkthrough g={g} conflict={conflict} go={go} />
          <p>{name(g.moderator)} · Moderator</p>
          {Object.entries(g.result.roles).map(([p, r]) => (
            <span className="role-chip" key={p}>
              {name(p)} · {(zh ? rolesZh : labels)[r] ?? "Invalid"}
            </span>
          ))}
          {jumped?.expected && (
            <section className="journey">
              <h3>How replay caught the moderator</h3>
              <ol>
                <li>The wolf chose {name(jumped.expected)}.</li>
                <li>The moderator announced {name(jumped.actual!)}.</li>
                <li>
                  At audit the verifier opened the encrypted order and compared
                  both targets.
                </li>
                <li>
                  The moderator forfeited{" "}
                  {g.result.penalties?.[g.moderator] ?? 0} CTSI. The remaining
                  eligible seats share the pot after the host fee.
                </li>
              </ol>
              <button
                onClick={() => {
                  go(conflict + 1);
                  document.getElementById("match-history")?.scrollIntoView();
                }}
              >
                Inspect the conflicting turn
              </button>
            </section>
          )}
          <details>
            <summary>
              {zh ? "依時間顯示行動" : "Reveal chronological actions"}
            </summary>
            {g.history.map((e, i) => (
              <button className="quiet" key={i} onClick={() => go(i + 1)}>
                {zh ? "回合" : "Turn"} {e.turn} ·{" "}
                {e.action === "move"
                  ? name(e.actor) +
                    " · " +
                    (revealed(g, i, name) || "Order unavailable")
                  : summary(e, name, zh)}
              </button>
            ))}
          </details>
        </article>
      )}
      <article className="review" id="match-history">
        <div className="bar">
          <h2>{zh ? "對局紀錄" : "Match history"}</h2>
          <small>
            {position} / {end}
          </small>
        </div>
        {g.tiebreak?.selected &&
          g.tiebreak.turn &&
          event.turn >= g.tiebreak.turn && (
            <p>
              <strong>Tie-break draw</strong> ·{" "}
              {g.tiebreak.candidates?.map(name).join(", ")} tied. The original
              seat draw contributions selected {name(g.tiebreak.selected)} for
              elimination.
            </p>
          )}
        <div className="timeline">
          {Object.keys(g.keys).map((p) => {
            const last = events
              .slice()
              .reverse()
              .find((e) => e.actor === p);
            const fallen = events.some(
              (e) =>
                e.eliminated === p ||
                casualties(e).includes(p) ||
                (e.actor === p && e.action === "reveal"),
            );
            return (
              <div
                key={p}
                className={
                  event.actor === p
                    ? "current"
                    : position !== conflict + 1
                      ? ""
                      : p === jumped?.expected
                        ? "expected"
                        : p === jumped?.actual
                          ? "announced"
                          : ""
                }
              >
                <b>{name(p)}</b>
                <br />
                {position === conflict + 1 && p === jumped?.expected
                  ? "Hunt target"
                  : position === conflict + 1 && p === jumped?.actual
                    ? "False announcement"
                    : fallen
                      ? "Fallen"
                      : last?.action === "kill" &&
                          typeof last.value === "string"
                        ? "Announced victim"
                        : (last && seatActions[last.action]) || "Waiting"}
              </div>
            );
          })}
        </div>
        <p aria-live="polite">
          {zh ? "回合" : "Turn"} {event.turn} · {summary(event, name, zh)}{" "}
          {revealed(g, position - 1, name)}
        </p>
        {position === conflict + 1 && jumped?.expected && (
          <strong>
            Replay evidence · The wolf chose {name(jumped.expected)}. The
            moderator announced {name(jumped.actual!)}.
          </strong>
        )}
        {g.phase === "closed" && <ReplayLink g={g} position={position} />}
        <input
          aria-label="Replay position"
          type="range"
          min={1}
          max={end}
          value={position}
          onChange={(e) => go(+e.target.value)}
        />
        <div className="bar">
          <button
            className="quiet"
            disabled={position <= 1}
            onClick={() => go(position - 1)}
          >
            {zh ? "上一步" : "Previous"}
          </button>
          <button
            onClick={() => {
              if (!playing && position === end) seek(1);
              play(!playing);
            }}
          >
            {zh
              ? playing
                ? "暫停"
                : "播放重播"
              : playing
                ? "Pause"
                : "Play replay"}
          </button>
          <button
            className="quiet"
            disabled={position === end}
            onClick={() => go(position + 1)}
          >
            {zh ? "下一步" : "Next"}
          </button>
          {conflict >= 0 && (
            <button onClick={() => go(conflict + 1)}>
              {zh ? "前往爭議事件" : "Jump to discrepancy"}
            </button>
          )}
        </div>
        <details>
          <summary>{zh ? "事件紀錄" : "Event log"}</summary>
          {events.map((e, i) => (
            <button key={i} className="quiet" onClick={() => go(i + 1)}>
              {zh ? "回合" : "Turn"} {e.turn} · {summary(e, name, zh)}
            </button>
          ))}
        </details>
      </article>
      <Inspector {...props} />
    </>
  );
}

function Ballots({ g, go }: { g: Game; go: (step: number) => void }) {
  const zh = useChinese(),
    name = usePlayerName();
  const turns = new Map<
    number,
    { last: number; counts: Map<string, number>; total: number }
  >();
  g.history.forEach((e, i) => {
    if (e.action !== "vote" || typeof e.value !== "string") return;
    const ballot = turns.get(e.turn) ?? {
      last: 0,
      counts: new Map<string, number>(),
      total: 0,
    };
    ballot.counts.set(e.value, (ballot.counts.get(e.value) ?? 0) + 1);
    ballot.last = i + 1;
    ballot.total++;
    turns.set(e.turn, ballot);
  });
  if (!turns.size) return null;
  return (
    <details>
      <summary>
        {zh ? "投票分析" : "Voting breakdown"} · {turns.size}
      </summary>
      {[...turns].map(([turn, b]) => (
        <section key={turn}>
          <h3>
            {zh ? "回合" : "Turn"} {turn} · {b.total} {zh ? "票" : "votes"}
          </h3>
          {[...b.counts]
            .sort((a, b) => b[1] - a[1])
            .map(([p, count]) => (
              <label key={p}>
                {name(p)} · {count}/{b.total}
                <progress value={count} max={b.total} />
              </label>
            ))}
          <button className="quiet" onClick={() => go(b.last)}>
            {zh ? "前往最後一票" : "Jump to last ballot"}
          </button>
        </section>
      ))}
    </details>
  );
}
