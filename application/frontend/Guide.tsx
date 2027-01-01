import { translate } from "./messages";
import { useRef, useState } from "react";
import { Language, useChinese } from "./Language";
import { ChineseRules, PracticeRoles } from "./PracticeRoles";
import { Icon } from "./Village";
function PackRules() {
  return (
    <section className="pack-rules">
      <small>9 seats · 8 players + 1 moderator</small>
      <h3>How to win · 屠邊</h3>
      <p>
        The village wins when both wolves are gone. Wolves win if they eliminate
        all three ordinary villagers or all three special roles. Two wolves
        facing one villager and one special role must keep playing.
      </p>
      <p>
        The moderator’s browser handles private reports and resolves orders. The
        moderator can only listen and read village chat. Gas still applies.
        Opening this guide does not pause a deadline.
      </p>
      <h3>Who knows what?</h3>
      <table>
        <thead>
          <tr>
            <th>Who</th>
            <th>What they learn during play</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>Everyone</th>
            <td>
              Who fell at dawn, public votes and who was voted out. Roles and
              night causes stay hidden.
            </td>
          </tr>
          <tr>
            <th>2 Wolves</th>
            <td>
              Each other’s identity. In human rooms, join chat during the hunt
              to coordinate privately.
            </td>
          </tr>
          <tr>
            <th>1 Seer</th>
            <td>
              One other living player’s side each night. A good result could be
              any village role.
            </td>
          </tr>
          <tr>
            <th>1 Witch</th>
            <td>The intended victim only while the antidote remains.</td>
          </tr>
          <tr>
            <th>1 Hunter</th>
            <td>Whether they can shoot. Poison blocks the shot.</td>
          </tr>
          <tr>
            <th>3 Villagers</th>
            <td>
              Their own roles and public information. Anyone can bluff in
              discussion.
            </td>
          </tr>
        </tbody>
      </table>
      <h3>Night · One attack</h3>
      <p>
        The first valid wolf order recorded in InputBox wins. If one wolf picks
        Iris first and the other picks Ash later, only Iris is attacked. Wolves
        may target themselves or each other.
      </p>
      <p>
        The Witch can save the target, poison another player or pass. One
        antidote and one poison per game, one potion per night. No self-healing.
        If Iris is saved, the moderator announces a peaceful night. Iris gets no
        private alert.
      </p>
      <p>
        A Hunter killed by wolves may shoot one other living player or pass
        before dawn. A voted-out Hunter gets the same choice after the vote.
      </p>
      <p>
        When you have no decision, your client sends an encrypted Noop after a
        short random delay. Approve the request if you sign manually. Keep the
        game open.
      </p>
      <h3>Day · Discuss and vote</h3>
      <p>
        First-night casualties and voted-out players get a last-words window.
        Afterward they can listen. Later night casualties leave silently.
      </p>
      <p>
        Votes are public and final. Everyone living votes again on tied leaders.
        A draw narrows more than three leaders to three. A persistent tie ends
        in a draw among leaders after three revotes or when another cannot fit.
      </p>
      <h3>Final audit</h3>
      <p>
        The moderator publishes evidence. Replay opens roles and orders, checks
        private reports and casualties, and verifies the winner. A missed turn
        can interrupt the game.
      </p>
      <h3>Optional stakes · Human rooms</h3>
      <p>
        Bot Pack requires a Portal deposit of mock CTSI. In paid rooms, nine
        equal stakes fund a 4% host fee. The moderator and each winning player,
        including fallen teammates, earn 6% before gas.
      </p>
      <p>
        At 2,500 CTSI per seat, the host gets 900. The moderator and winners
        each receive 2,650. Losing wolves receive 1,525 each and losing village
        players receive 2,275 each. A missed turn or proven violation can
        forfeit the entire stake. The other seats split the available pool after
        the host fee.
      </p>
    </section>
  );
}
export function Guide({
  demo = false,
  pack = false,
}: {
  demo?: boolean;
  pack?: boolean;
}) {
  const zh = useChinese();
  const [practice, train] = useState(false);
  const [expanded, show] = useState(pack);
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="guide"
        onClick={() => {
          show(pack);
          train(false);
          dialog.current?.showModal();
          dialog.current?.scrollTo(0, 0);
        }}
      >
        <Icon id="book" />{" "}
        {zh
          ? pack
            ? "九人局規則"
            : "遊戲說明"
          : pack
            ? "Pack rules"
            : "How to play"}
      </button>
      <dialog className="rulebook" ref={dialog} aria-labelledby="guide-title">
        <div className="bar">
          <h2 id="guide-title">{translate(zh, "How to play")}</h2>
          <Language />
          <button
            className="quiet"
            aria-label="Close guide"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        {zh ? (
          <details>
            <summary>入金、簽名與重新連線</summary>
            <p>
              預設由 MetaMask
              逐筆簽名。自動簽名只適用本局，重新整理後恢復手動簽名。公開網路須另外備份臨時錢包的助記詞並轉入手續費。請勿輸入主錢包的助記詞。加密備份座位金鑰，以便換裝置時還原。
            </p>
          </details>
        ) : (
          <details>
            <summary>Funding, signing and returning to a game</summary>
            <p>
              Reserve for free. Deposit through the Portal and wait for your L2
              credit. Everyone needs enough available CTSI before registration.
              Each wallet registers separately.
            </p>
            <p>
              Manual signing is the default. Optional auto-sign lasts one game.
              Anvil supplies test gas locally. On public networks, save the new
              gas wallet backup privately and fund that address yourself. Never
              enter your main wallet’s recovery phrase.
            </p>
            <p>
              Reloading switches to manual signing. Return in the same tab with
              the same account. Keep an encrypted seat backup for another
              device. Deadlines continue while offline.
            </p>
          </details>
        )}
        <div className="guide-switch">
          <button
            aria-pressed={!practice && !expanded}
            onClick={() => {
              train(false);
              show(false);
            }}
          >
            {translate(zh, "Overview")}
          </button>
          <button
            aria-pressed={!practice && expanded}
            onClick={() => {
              train(false);
              show(true);
            }}
          >
            {translate(zh, "Pack rules")}
          </button>
          <button aria-pressed={practice} onClick={() => train(true)}>
            {translate(zh, "Role practice")}
          </button>
        </div>
        {practice ? (
          <PracticeRoles />
        ) : zh ? (
          <ChineseRules pack={expanded} />
        ) : expanded ? (
          <PackRules />
        ) : (
          <>
            {demo ? (
              <>
                <h3>Choose a Devnet table</h3>
                <p>
                  Play alone or share a screen with a friend. The computer fills
                  every remaining seat, including the moderator. Only open your
                  own role. You can also watch a match or catch a dishonest
                  moderator.
                </p>
              </>
            ) : (
              <>
                <h3>Gather your table</h3>
                <p>
                  Reserve or leave for free. Open Deposit / withdraw to approve
                  the Portal and deposit from L1. Wait for L2 credit before
                  registering. Once all seats are ready, the first seat starts
                  registration. Register each seat to enter the moderator draw.
                  If selected, keep this room open. Your browser deals roles,
                  announces results, checks victory and submits the audit.
                  Approve any wallet prompts. You can read and listen to village
                  chat only.
                </p>
              </>
            )}
            <h3>Night · Keep your role secret</h3>
            <p>
              Classic has four villagers and one wolf. Pack adds a second wolf,
              a Seer, a Witch and a Hunter with three ordinary villagers. Night
              actions are encrypted. At dawn the moderator announces only who
              died or that everyone survived. Fallen players keep their roles
              secret until the final audit.
            </p>
            <h3>Day · Find the wolf</h3>
            <p>
              {!demo && "Discuss suspicions in village chat. "} Select a player,
              then confirm your public vote. Votes are final. Everyone votes
              again for the tied leaders. Ties above three are drawn down to
              three candidates. After three revotes or when another revote
              cannot fit, a replayable draw eliminates one remaining tied
              leader.
            </p>
            <h3>Winning and verification</h3>
            <p>
              The village wins by eliminating every wolf. Classic wolves win at
              parity. Pack wolves must eliminate all ordinary villagers or all
              three special roles. The moderator publishes evidence for replay.
              Players can challenge the result.
            </p>
            {demo ? (
              <p>
                Both bot modes lock 2,500 mCTSI per seat. Approve and deposit
                from Anvil through the Portal first. Deadlines run on chain
                time. Leaving early can forfeit your stake.
              </p>
            ) : (
              <p>
                In paid games the host earns 4% per registered seat in a full
                room. Missing a required turn can cost your entire deposit.
                Winnings are provisional until Dave finalizes the result.
              </p>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
