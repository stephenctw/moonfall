import { translate } from "./messages";
import { localMessage, useChinese, phasesZh } from "./Language";
import { History } from "./History";
import { Transactions } from "./wallet/Transactions";
import { Funds } from "./wallet/Funds";
import { app } from "../../infrastructure/deployment/deployment";
import { GasReturn } from "./wallet/GasReturn";
import { duration } from "./Deadline";
import type { PageProps } from "./App";
export function WalletStatus(props: PageProps) {
  const {
    who,
    id,
    open,
    g,
    lobby,
    error,
    warn,
    busy,
    history,
    historyPage,
    watch,
    now,
    run,
  } = props.connection;
  const { account } = props.rooms;
  const zh = useChinese();
  return (
    <>
      {" "}
      {lobby && lobby.turns.length > 1 && (
        <details>
          <summary>Pending actions · {lobby.turns.length}</summary>
          {lobby.turns.map((t) => (
            <button className="room" key={t.id} onClick={() => open(t.id)}>
              {t.id} · {t.phase} · {duration(Math.max(0, t.deadline - now))}
            </button>
          ))}
        </details>
      )}
      {app && who && !id && account?.resume?.length ? (
        <section
          className="resume-list"
          aria-label={translate(zh, "Rejoin a game")}
        >
          <h2>{translate(zh, "Your active games")}</h2>
          {account.resume.map((r) => (
            <button key={r.id} className="room" onClick={() => open(r.id)}>
              <strong>
                {translate(zh, "Rejoin")} · {r.id}
              </strong>
              <span>
                {r.moderating ? translate(zh, "Moderator · ") : ""}
                {zh ? (phasesZh[r.phase] ?? r.phase) : r.phase} ·{" "}
                {duration(Math.max(0, r.deadline - now))}
              </span>
            </button>
          ))}
        </section>
      ) : null}
      {app && who && !id && (
        <History key={"history-" + who} who={who} open={open} />
      )}
      {app && who && <GasReturn key={who} who={who} busy={busy} />}
      {app && who && (
        <Transactions
          who={who}
          room={g?.id === id && !watch ? g : undefined}
          now={now}
        />
      )}
      {app && who && lobby && who in lobby.balances && (
        <Funds key={who} {...{ who, lobby, busy, run, history, historyPage }} />
      )}
      {error && (
        <aside role="alert" onClick={() => warn("")}>
          {localMessage(error, zh)} ×
        </aside>
      )}
      {busy && <aside>{translate(zh, "Submitting action…")}</aside>}
    </>
  );
}
