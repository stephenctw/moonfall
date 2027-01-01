import { translate } from "./messages";
import { Language, useChinese } from "./Language";
import { Statistics } from "./Statistics";
import { Guide } from "./Guide";
import {
  app,
  remote,
  realFunds,
  unit,
} from "../../infrastructure/deployment/deployment";
import { CreateRoom } from "./CreateRoom";
import { Links } from "./Discover";
import type { PageProps } from "./App";
import { RoomList } from "./RoomList";
export function LobbyPage(props: PageProps) {
  const { who, busy } = props.connection;
  const playDevnet = import.meta.env.MODE === "devnet" && app && !remote;
  const {
    addresses,
    waiting,
    settings,
    needsDeposit,
    privateRoom,
    restrict,
    guests,
    invite,
    validRoster,
    nameField,
    quickMatch,
    reserveRoom,
  } = props.rooms;
  const { menu } = props;
  const { capacity } = props.rooms.settings;
  const zh = useChinese();
  return (
    <>
      {" "}
      <>
        <section className="hero">
          <small>{translate(zh, "Werewolf · 6 or 9 seats")}</small>
          <h1>{translate(zh, "Find the wolf.")}</h1>
          <p>{translate(zh, "Classic has one wolf. Pack has two.")}</p>
          <div className="language-bar">
            <Guide demo={!!playDevnet} />
            <Language />
          </div>
        </section>
        {app && (
          <details className="journey">
            <summary>
              First game ·{" "}
              {!who
                ? translate(zh, "Connect a wallet")
                : needsDeposit
                  ? translate(zh, "Fund your seat")
                  : translate(zh, "Choose a room")}
            </summary>
            <ol>
              <li>
                Get {unit} and gas on{" "}
                {remote
                  ? realFunds
                    ? "Ethereum mainnet"
                    : "Sepolia"
                  : "local Anvil"}
                . {playDevnet ? "Bot modes use shared Anvil wallets." : ""}
              </li>
              <li>
                Use Deposit / withdraw to approve the exact amount, then deposit
                through the Portal. Wait for L2 credit.
              </li>
              <li>
                Reserve a seat, check the roster and register once everyone is
                funded. Save a seat backup.
              </li>
              <li>
                Play with this tab open. Turn alerts can notify you at the start
                and at 30 and 10 seconds remaining.
              </li>
              <li>
                Review revealed roles, orders and earnings after audit. Follow
                Blockchain activity for Dave finality.
              </li>
              <li>
                Reuse your L2 balance or request a withdrawal. Claim the voucher
                when the proof is ready.
              </li>
            </ol>
          </details>
        )}
        <Links />
        {menu}
        {app && <Statistics />}
        <div className="layout lobby">
          <RoomList {...props} />{" "}
          <CreateRoom
            settings={settings}
            privateRoom={privateRoom}
            validRoster={validRoster}
            access={
              app && (
                <section>
                  <label className="opt-in">
                    <input
                      type="checkbox"
                      checked={privateRoom}
                      onChange={(e) => restrict(e.target.checked)}
                    />
                    {translate(zh, "Invite only")}
                  </label>
                  {privateRoom && (
                    <>
                      <label>
                        {translate(zh, "Guest wallet addresses")} ·{" "}
                        {addresses.length}/{capacity - 1}
                        <textarea
                          rows={4}
                          autoCapitalize="none"
                          spellCheck={false}
                          value={guests}
                          onChange={(e) => invite(e.target.value)}
                          aria-invalid={!validRoster}
                        />
                      </label>
                      <p>
                        {translate(
                          zh,
                          "Enter one distinct public address per guest. Your wallet is included automatically. The relay receives the list and registration publishes the roster.",
                        )}
                      </p>
                      {!validRoster && (
                        <p role="status">
                          {translate(
                            zh,
                            "Check the address count, format and duplicates.",
                          )}
                        </p>
                      )}
                    </>
                  )}
                </section>
              )
            }
            nameField={nameField}
            disabled={!who || !waiting.online || busy}
            quick={() => void quickMatch()}
            create={() => void reserveRoom("create")}
          />
        </div>
      </>
    </>
  );
}
