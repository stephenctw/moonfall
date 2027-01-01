import { useEffect, useState } from "react";
import { inspect } from "../../infrastructure/cartesi/network";
import { app, chain } from "../../infrastructure/deployment/deployment";
import { CartesiCredit } from "./CartesiCredit";
import { Language, useChinese, phasesZh } from "./Language";
import type { Lobby, Game } from "./model";
import { Replay } from "./Review";
import { name } from "../../infrastructure/networking/players";

export function Links() {
  const zh = useChinese();
  return (
    <nav className="discover-links" aria-label={zh ? "認識遊戲" : "Discover"}>
      <a href="?view=learn">
        {zh ? "Cartesi 如何運作" : "How Cartesi powers Moonfall"}
      </a>
      <a href="?view=explore">{zh ? "對局瀏覽器" : "Match explorer"}</a>
    </nav>
  );
}

export function Discover({ explore }: { explore: boolean }) {
  const zh = useChinese();
  return (
    <main>
      <header>
        <div className="brand-stack">
          <a className="brand" href={location.pathname}>
            Moonfall
          </a>
          <CartesiCredit />
        </div>
        <Language />
      </header>
      <Links />
      {explore ? <Explorer /> : <Lesson />}
      <footer>
        <a href={location.pathname}>{zh ? "返回大廳" : "Return to lobby"}</a>
      </footer>
    </main>
  );
}

function Lesson() {
  const zh = useChinese();
  const [step, pick] = useState(0);
  const [announcement, choose] = useState(5);
  const honest = announcement === 2;
  const steps = zh
    ? [
        [
          "提交",
          "狼人選擇 2 號。瀏覽器加密夜間行動，再透過 InputBox 送出。旁觀者只能看見密文。",
        ],
        ["主持", "主持人打開密文並公佈受害者。試著選擇正確或錯誤的目標。"],
        [
          "重播",
          "遊戲結束時主持人公開本局證據金鑰。Cartesi 機器內的 Python 規則重新執行行動，並比對公佈結果。",
        ],
        [
          "結算",
          "派彩先記入 L2。玩家能挑戰紀錄，Dave 則處理驗證者之間的運算爭議。提領另需憑證與最終確認。",
        ],
      ]
    : [
        [
          "Submit",
          "The wolf targets seat 2. The browser encrypts the night order and sends it through InputBox. Spectators see ciphertext.",
        ],
        [
          "Moderate",
          "The moderator opens the order and reports a victim. Try reporting the intended target or a different villager.",
        ],
        [
          "Replay",
          "At the end of play the moderator publishes the one-game evidence key. The Python rules inside the Cartesi Machine replay the recorded actions and compare the announcement.",
        ],
        [
          "Settle",
          "Payouts credit L2. Players can challenge the record. Dave resolves disagreements between validators about computation. Withdrawal needs a separate voucher and finality.",
        ],
      ];
  return (
    <section className="learn">
      <small>
        {zh ? "互動範例 · 無需錢包" : "Interactive example · No wallet"}
      </small>
      <h1>{zh ? "Cartesi 如何運作" : "How Cartesi powers Moonfall"}</h1>
      <div className="lesson-steps">
        {steps.map(([title], i) => (
          <button
            key={i}
            className={i === step ? "" : "quiet"}
            aria-current={i === step ? "step" : undefined}
            onClick={() => pick(i)}
          >
            {i + 1} · {title}
          </button>
        ))}
      </div>
      <article aria-live="polite">
        <h2>{steps[step][0]}</h2>
        <p>{steps[step][1]}</p>
        {step === 0 ? (
          <p>
            <strong>1 → InputBox → Cartesi</strong> ·{" "}
            {zh
              ? "六席各 2,500 測試 CTSI"
              : "Six seats at 2,500 test CTSI each"}
          </p>
        ) : (
          <>
            <p>{zh ? "狼人的目標" : "Wolf’s target"} · 2</p>
            <div className="bar">
              {[2, 5].map((n) => (
                <button
                  key={n}
                  aria-pressed={announcement === n}
                  className={announcement === n ? "" : "quiet"}
                  onClick={() => choose(n)}
                >
                  {zh ? "公佈" : "Announce seat"} {n}
                </button>
              ))}
            </div>
            {step >= 2 && (
              <h3>
                {honest
                  ? zh
                    ? "紀錄一致"
                    : "Orders agree"
                  : zh
                    ? "目標不符 · 2 ≠ 5"
                    : "Wrong victim · 2 ≠ 5"}
              </h3>
            )}
            {step === 3 && (
              <p>
                {honest
                  ? zh
                    ? "假設其他行動均有效，主持人收到 2,800。"
                    : "With all other actions valid and a verified winner, the moderator receives 2,800."
                  : zh
                    ? "主持人被沒收全部押金，收到 0。其餘五席各得 2,880，平台收到 600。"
                    : "The moderator forfeits the stake and receives 0. Each other seat gets 2,880. The host earns 600."}
              </p>
            )}
          </>
        )}
        <button onClick={() => pick((step + 1) % 4)}>
          {step === 3
            ? zh
              ? "重新開始"
              : "Start over"
            : zh
              ? "繼續"
              : "Continue"}
        </button>
      </article>
      <p>
        {zh
          ? "這是教學範例。用下方指令執行真實的本機驗證。"
          : "This illustration uses Classic rules. Run the local verifier on a complete synthetic game with"}
      </p>
      <code>./start playground dishonest</code>
    </section>
  );
}

function Explorer() {
  const zh = useChinese();
  const room = new URLSearchParams(location.search).get("match") ?? "";
  const [page, flip] = useState(0);
  const [lobby, list] = useState<Lobby>();
  const [g, show] = useState<Game>();
  const [error, fail] = useState(false);
  useEffect(() => {
    let live = true,
      timer: number;
    async function poll() {
      try {
        if (room) {
          if (!/^[a-z0-9-]{1,32}$/.test(room)) throw Error();
          const game = await inspect(room);
          if (!game || game.id !== room || !game.history) throw Error();
          if (live) show(game);
          if (game.phase === "closed") {
            if (live) fail(false);
            return;
          }
        } else {
          const data = await inspect("", undefined, { page });
          if (live) list(data);
        }
        if (live) fail(false);
      } catch {
        if (live) fail(true);
      }
      if (live) timer = window.setTimeout(poll, 6000);
    }
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [page, room]);
  return (
    <section>
      <h1>{zh ? "對局瀏覽器" : "Match explorer"}</h1>
      <p>
        {app ? chain.name : zh ? "本機練習" : "Local practice"} ·{" "}
        {zh
          ? "唯讀模式。輸入房間代號查詢已結算的對局。"
          : "Read-only view. Look up settled games by room ID."}
      </p>
      <form className="bar">
        <input type="hidden" name="view" value="explore" />
        <label>
          {zh ? "房間代號" : "Room ID"}
          <input
            name="match"
            defaultValue={room}
            pattern="[a-z0-9-]{1,32}"
            maxLength={32}
            required
          />
        </label>
        <button>{zh ? "查詢" : "Look up"}</button>
      </form>
      {error && (
        <p role="alert">
          {zh
            ? "找不到對局或節點無法連線。"
            : "Match unavailable or node disconnected."}
        </p>
      )}
      {room && <a href="?view=explore">{zh ? "所有對局" : "Browse rooms"}</a>}
      {g && (
        <>
          <h2>
            {g.id} · {zh ? phasesZh[g.phase] : g.phase}
          </h2>
          {g.phase !== "closed" && (
            <p>
              {zh ? "公開投票" : "Public votes"} ·{" "}
              {Object.entries(g.votes)
                .map(([p, v]) => name(p) + " → " + name(v))
                .join(" · ") || "—"}
            </p>
          )}
          <Replay g={g} />
        </>
      )}
      {!room && lobby && (
        <>
          <p>
            {lobby.total} {zh ? "間房間" : "rooms"}
          </p>
          {lobby.games.map((r) => (
            <a
              className="room"
              key={r.id}
              href={"?view=explore&match=" + encodeURIComponent(r.id)}
            >
              <strong>{r.id}</strong>
              <span>
                {r.players.length}/{r.capacity} ·{" "}
                {zh ? phasesZh[r.phase] : r.phase} →
              </span>
            </a>
          ))}
          <div className="bar">
            <button disabled={!lobby.page} onClick={() => flip(lobby.page - 1)}>
              {zh ? "上一頁" : "Previous"}
            </button>
            <button
              disabled={(lobby.page + 1) * lobby.pageSize >= lobby.total}
              onClick={() => flip(lobby.page + 1)}
            >
              {zh ? "下一頁" : "Next"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function Feedback() {
  const zh = useChinese();
  const [note, write] = useState("");
  function save() {
    const url = URL.createObjectURL(
      new Blob([note.trim()], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "moonfall-feedback.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  return (
    <details>
      <summary>
        {zh ? "提供意見或回報問題" : "Feedback and bug reports"}
      </summary>
      <p>
        {zh
          ? "只會儲存下方文字。請勿填入錢包密鑰、備份、未公開身分或聊天紀錄。"
          : "Only your text is saved. Leave out keys, backups, unrevealed roles and private chat. Review your report before sharing it publicly."}
      </p>
      <label>
        {zh ? "問題與重現步驟" : "What happened and how to reproduce it"}
        <textarea
          rows={4}
          maxLength={4000}
          value={note}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <div className="bar">
        <button disabled={!note.trim()} onClick={save}>
          {zh ? "儲存回報" : "Save report"}
        </button>
        <a
          href="https://github.com/stephenctw/moonfall/issues/new"
          target="_blank"
          rel="noreferrer"
        >
          {zh ? "開啟空白公開議題" : "Open blank GitHub issue"}
        </a>
      </div>
    </details>
  );
}
