import { translate } from "./messages";
import { useChinese } from "./Language";
import { inspect } from "../../infrastructure/cartesi/network";
import { remote } from "../../infrastructure/deployment/deployment";
import { useState } from "react";
import { usePlayerName } from "../../infrastructure/networking/players";
import { Game } from "./model";
export function AuditWalkthrough({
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
export function ExportMatch({ g }: { g: Game }) {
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
          translate(
            zh,
            "Transcript matches the freshly fetched node notice and digest. Run the command below for full rules verification.",
          ),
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
          translate(zh, "Local replay and payouts agree") +
            " · " +
            data.status +
            " · SHA-256 " +
            data.sha256,
        );
      }
    } catch {
      report(
        translate(
          zh,
          "Could not confirm the result. Download the transcript and run the command below.",
        ),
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
      <summary>{translate(zh, "Verify independently")}</summary>
      <button disabled={checking} onClick={verify}>
        {checking
          ? translate(zh, "Checking…")
          : remote
            ? translate(zh, "Recheck notice digest")
            : translate(zh, "Run local replay")}
      </button>
      <p role="status" style={{ overflowWrap: "anywhere" }}>
        {result}
      </p>
      <p>
        This completed transcript includes public one-game audit evidence. Keep
        the original bytes for digest comparison.
      </p>
      <button onClick={save}>{translate(zh, "Download transcript")}</button>
      <p>{translate(zh, "Run in the Moonfall repository")}</p>
      <code>./start verify-match {g.id}.json</code>
      <p>
        {g.versions
          ? (zh
              ? "協定 / 規則 / 派彩版本"
              : "Protocol / rules / economy versions") +
            " · " +
            [g.versions.protocol, g.versions.rules, g.versions.economy].join(
              " / ",
            )
          : zh
            ? "未標記版本。僅在確認使用舊派彩規則後才加入 --legacy-economy。"
            : "Unversioned replay. Add --legacy-economy only for a confirmed pre-rebalance game."}
      </p>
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
