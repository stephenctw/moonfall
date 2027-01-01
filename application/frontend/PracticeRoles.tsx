import { useState } from "react";
import { useChinese } from "./Language";
type Text = [string, string];
type Lesson = {
  role: Text;
  question: Text;
  options: Text[];
  correct: number;
  why: Text;
};
const lessons: Lesson[] = [
  {
    role: ["Werewolf", "狼人"],
    question: [
      "You targeted Ash first. Your teammate then targeted Elm. Who is attacked?",
      "你先選擇襲擊阿樹，狼隊友接著選了小榆。誰會被襲擊？",
    ],
    options: [
      ["Both", "兩個人"],
      ["Ash", "阿樹"],
      ["Elm", "小榆"],
    ],
    correct: 1,
    why: [
      "The first valid wolf order recorded in InputBox decides the only attack. Coordinate in wolf chat and both submit.",
      "以 InputBox 收到的第一筆有效指令為準，每晚只襲擊一人。先在狼隊頻道協調，兩位狼人都要送出指令。",
    ],
  },
  {
    role: ["Seer", "預言家"],
    question: [
      "Your private report says Elm is good. What can you conclude?",
      "你查驗小榆，收到好人結果。你能確定什麼？",
    ],
    options: [
      ["Elm is an ordinary villager", "小榆是平民"],
      ["Elm is the Witch", "小榆是女巫"],
      ["Elm is on the village side", "小榆屬於好人陣營"],
    ],
    correct: 2,
    why: [
      "Inspect one other living player each night. The report reveals their side only. You decide what to tell the village.",
      "每晚查驗一名其他存活玩家。你只會得知陣營，白天可自行決定是否公開。",
    ],
  },
  {
    role: ["Witch", "女巫"],
    question: [
      "The wolves targeted you. Both potions remain. What can you do?",
      "今晚狼人襲擊你，兩瓶藥都還在。你可以怎麼做？",
    ],
    options: [
      ["Poison another player or pass", "毒另一人或不使用藥水"],
      ["Heal myself", "自救"],
      ["Use both potions", "兩瓶都用"],
    ],
    correct: 0,
    why: [
      "No self-healing. Each potion can be used once per game, at most one per night. After using the antidote, you stop seeing the target.",
      "女巫不能自救。解藥與毒藥各限用一次，每晚最多用一瓶。用過解藥後就看不到刀口。",
    ],
  },
  {
    role: ["Hunter", "獵人"],
    question: [
      "The Witch poisoned you. Can you take a final shot?",
      "你被女巫毒死，可以開槍嗎？",
    ],
    options: [
      ["Yes, before dawn", "可以，在天亮前開槍"],
      ["No, poison blocks it", "不行，中毒不能開槍"],
    ],
    correct: 1,
    why: [
      "If killed by wolves or voted out, you may shoot one other living player or pass. Poison prevents the shot.",
      "被狼襲擊致死或遭投票放逐時，可以帶走另一名存活玩家，也能放棄。中毒則無法開槍。",
    ],
  },
  {
    role: ["Villager", "平民"],
    question: [
      "Two wolves, one ordinary villager and one Seer survive. What happens?",
      "場上剩兩狼、一民、一位預言家。接下來呢？",
    ],
    options: [
      ["The game continues", "繼續遊戲"],
      ["Wolves win at parity", "狼人人數相同就獲勝"],
    ],
    correct: 0,
    why: [
      "Pack uses side elimination. Wolves must eliminate all ordinary villagers or all special roles. Use public votes and discussion to identify them.",
      "九人局採屠邊制。狼人須淘汰全部平民或全部神職。利用公開票型與發言找出狼人。",
    ],
  },
  {
    role: ["Moderator", "主持人"],
    question: [
      "You know the wolf. How can you help during discussion?",
      "你知道誰是狼人，討論時可以怎麼做？",
    ],
    options: [
      ["Hint in voice chat", "用語音暗示"],
      ["Tell a villager privately", "私下告訴平民"],
      ["Listen without giving clues", "只聆聽，不給提示"],
    ],
    correct: 2,
    why: [
      "The moderator is neutral. Keep the tab open to resolve orders and publish evidence. Replay checks reports and casualties. Missing the audit can cost the entire stake.",
      "主持人須保持中立。保持分頁開啟，讓程式結算夜間指令並公開驗證資料。重播會核對回報與傷亡，未完成驗證可能損失全部押金。",
    ],
  },
];
export function PracticeRoles() {
  const lang = useChinese() ? 1 : 0;
  const [current, select] = useState(0),
    [answers, answer] = useState<Record<number, number>>({});
  const lesson = lessons[current],
    picked = answers[current];
  const solved = lessons.filter((l, i) => l.correct === answers[i]).length;
  const done = solved === lessons.length;
  return (
    <section className="lessons">
      <small>
        {lang
          ? "離線練習 · 不會送出交易"
          : "Offline practice · No transactions"}{" "}
        · {solved}/{lessons.length}
      </small>
      <div className="role-grid">
        {lessons.map((l, i) => (
          <button
            key={i}
            type="button"
            className="quiet"
            aria-pressed={current === i}
            onClick={() => select(i)}
          >
            {l.role[lang]}
            {answers[i] === l.correct ? " ✓" : ""}
          </button>
        ))}
      </div>
      <h3>{lesson.question[lang]}</h3>
      {lesson.options.map((option, i) => (
        <button
          className="answer"
          key={i}
          type="button"
          aria-pressed={picked === i}
          onClick={() => answer({ ...answers, [current]: i })}
        >
          {option[lang]}
        </button>
      ))}
      <div role="status">
        {picked !== undefined && (
          <p>
            <strong>
              {picked === lesson.correct
                ? lang
                  ? "答對了！"
                  : "Correct. "
                : lang
                  ? "再試一次。"
                  : "Try again. "}
            </strong>
            {lesson.why[lang]}
          </p>
        )}
      </div>
      {done ? (
        <button
          onClick={() => {
            select(0);
            answer({});
          }}
        >
          {lang ? "全部完成 · 再練一次" : "All six complete · Practice again"}
        </button>
      ) : (
        picked === lesson.correct && (
          <button
            onClick={() => {
              for (let n = 1; n <= lessons.length; n++) {
                const i = (current + n) % lessons.length;
                if (answers[i] !== lessons[i].correct) {
                  select(i);
                  break;
                }
              }
            }}
          >
            {lang ? "下一個角色" : "Next role"}
          </button>
        )
      )}
    </section>
  );
}
export function ChineseRules({ pack }: { pack: boolean }) {
  return (
    <section className="pack-rules">
      <h3>{pack ? "九人局 · 屠邊制" : "經典六人局"}</h3>
      <p>
        {pack
          ? "兩名狼人、三名平民、預言家、女巫、獵人和一位主持人。好人須淘汰所有狼人。狼人須淘汰所有平民或所有神職。"
          : "四名村民、一名狼人和一位主持人。淘汰狼人即可獲勝。狼人數量達到存活村民數時，狼人獲勝。"}
      </p>
      <h3>入座與押金</h3>
      <p>
        訂位和離開等候室都免費。透過 Portal 授權並存入 CTSI，等 L2
        餘額到帳。確認名單後按「我準備好了」，滿員後由第一位玩家啟動報名，所有人分別簽名。主持人由抽籤決定，只能旁聽，請保持分頁開啟。
      </p>
      <h3>夜晚 · 保密</h3>
      <p>
        每位存活玩家都要送出加密指令。沒有行動時程式會隨機延遲送出
        Noop。手動簽名仍需確認。天亮只公布死者，不公開身分或死因。
      </p>
      {pack && (
        <>
          <p>
            兩狼可用私人頻道討論，第一筆有效指令決定刀口，可自刀或襲擊隊友。預言家每晚查驗另一名存活者，只能得知陣營。
          </p>
          <p>
            女巫有解藥時才知道刀口，不可自救。解藥和毒藥各一次，每晚限用一瓶。獵人被狼殺或遭放逐時可開槍帶走另一人，也能放棄；被毒死不能開槍。
          </p>
        </>
      )}
      <h3>白天 · 公開投票</h3>
      <p>
        首夜死者與投票出局者可留遺言。存活玩家依座位順序發言，再自由討論。投票公開且不可更改。最高票平手時全體存活玩家重新投票。超過三人平手時抽出三位候選人。三次重投後仍平手或時間不足時，從同票者中抽籤決定。
      </p>
      <h3>結算與驗證</h3>
      <p>
        結束時主持人公開證據，重播核對身分、夜間行動與勝負。付費局滿員後平台收取每席
        4%。超時或作弊可能失去全部押金。可提出驗證挑戰，最終結算以 Dave
        確認為準。閱讀說明時倒數仍會繼續。
      </p>
      {pack && (
        <p>
          每席押金為 2,500 CTSI 時，平台取得 900，正常完成任務的主持人拿回
          2,650。獲勝方每人拿回 2,650，包含已出局的隊友。落敗的狼人每人拿回
          1,525，落敗的好人每人拿回 2,275。以上未扣除交易費。
        </p>
      )}
    </section>
  );
}
