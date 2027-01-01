import { translate } from "../messages";
import { useChinese } from "../Language";
import {
  keepGasSeat,
  preparePublic,
} from "../../../infrastructure/sessions/signers";
import { rpc } from "../../../infrastructure/wallet/client";
import { formatEther, type LocalAccount } from "viem";
import { gasUnits } from "../../economy";
import {
  remote,
  app,
  unit,
  chain,
} from "../../../infrastructure/deployment/deployment";
import { useRef, useState } from "react";

export function Enrollment({
  room,
  who,
  capacity,
  disabled,
  submit,
  children,
  stake,
}: {
  room: string;
  who: string;
  capacity: number;
  disabled: boolean;
  submit: (optIn: boolean, password?: string) => void;
  children: React.ReactNode;
  stake: number;
}) {
  const zh = useChinese();
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, protect] = useState("");
  const [enabled, enable] = useState(false);
  const [draft, set] = useState<{
    signer: LocalAccount;
    phrase: string;
    budget: bigint;
  }>();
  const [saved, ack] = useState(false);
  const [working, wait] = useState(false);
  const [error, warn] = useState("");
  async function generate() {
    wait(true);
    warn("");
    try {
      const { english, generateMnemonic, mnemonicToAccount } =
        await import("viem/accounts");
      const phrase = generateMnemonic(english);
      const budget =
        ((await rpc.getGasPrice()) * BigInt(gasUnits(capacity)) * 3n) / 2n;
      set({ phrase, signer: mnemonicToAccount(phrase), budget });
    } catch {
      warn("Could not prepare the gas wallet. Use manual signing or retry.");
    } finally {
      wait(false);
    }
  }
  async function enroll() {
    if (enabled && remote) {
      if (!draft || !saved) return;
      wait(true);
      warn("");
      try {
        if ((await rpc.getChainId()) !== chain.id) throw Error("Wrong network");
        const balance = await rpc.getBalance({ address: draft.signer.address });
        if (balance === 0n || balance < draft.budget)
          throw Error(
            "Insufficient ETH in the session wallet. Fund it or switch to manual signing.",
          );
        if (!dialog.current?.open) return;
        preparePublic(room, who, draft.signer);
      } catch (e) {
        warn(String(e));
        return;
      } finally {
        wait(false);
      }
    }
    dialog.current?.close();
    submit(enabled, password);
  }
  return (
    <>
      <button
        disabled={disabled}
        onClick={() => {
          if (!app) return submit(false);
          enable(false);
          dialog.current?.showModal();
        }}
      >
        {children}
      </button>
      {app && (
        <dialog
          onClose={() => {
            protect("");
            set(undefined);
            ack(false);
            warn("");
          }}
          onCancel={(e) => {
            if (working) e.preventDefault();
          }}
          ref={dialog}
          aria-labelledby="sign-title"
        >
          <small>{translate(zh, "First game transaction")}</small>
          <h2 id="sign-title">{translate(zh, "Signing for this game")}</h2>
          <p>
            {zh ? (
              <>
                {stake ? "報名將鎖定 " + stake + " " + unit : "本局免押金"}
                ，仍須支付交易費。若未滿員，逾時後會退還押金，但不退交易費。
              </>
            ) : (
              <>
                Registration{" "}
                {stake ? "locks " + stake + " " + unit : "is free of stakes"}{" "}
                and costs gas. If registration stays incomplete, stakes return
                after timeout. Gas is spent even then.
              </>
            )}
          </p>
          <label className="opt-in">
            <input
              type="checkbox"
              checked={enabled}
              disabled={working}
              onChange={(e) => {
                enable(e.target.checked);
                warn("");
              }}
            />
            {translate(zh, "Auto-sign this game")}
          </label>
          <p>
            {enabled
              ? "A temporary signer in this tab handles setup, moves, votes, checks and the audit for this room. You choose your actions. Reload for manual signing or revoke in MetaMask."
              : "Approve each transaction in MetaMask. Choose again next game."}
          </p>
          <p>Withdrawals, challenges and new games always need your wallet.</p>
          {enabled && remote && (
            <section>
              <p>
                Use a separate gas wallet on {chain.name}. Fund only this game's
                gas. ETH sent here is real on mainnet. Moonfall never moves ETH
                from your wallet automatically.
              </p>
              {!draft ? (
                <button disabled={working} onClick={generate}>
                  {translate(zh, "Create one-game gas wallet")}
                </button>
              ) : (
                <>
                  <p>
                    Save this new gas wallet’s recovery phrase privately before
                    funding it. Never share it. It disappears when you close
                    this dialog. You need it to recover unused ETH with a
                    compatible wallet. After revocation or settlement you can
                    also return unused ETH in this tab.
                  </p>
                  <details>
                    <summary>
                      {translate(zh, "Reveal gas wallet backup")}
                    </summary>
                    <code>{draft.phrase}</code>
                  </details>
                  <label className="opt-in">
                    <input
                      type="checkbox"
                      checked={saved}
                      onChange={(e) => {
                        if (e.target.checked)
                          keepGasSeat(room, who, draft.signer);
                        ack(e.target.checked);
                      }}
                    />
                    I saved this gas wallet’s recovery phrase
                  </label>
                  {saved && (
                    <>
                      <p>
                        Send at least {formatEther(draft.budget)} ETH on{" "}
                        {chain.name} to this session address. This is a gas
                        estimate. Prices can change.
                      </p>
                      <code>{draft.signer.address}</code>
                    </>
                  )}
                </>
              )}
            </section>
          )}
          {error && <p role="alert">{error}</p>}
          <label>
            {translate(zh, "Optional backup passphrase")}
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => protect(e.target.value)}
            />
          </label>
          <p>
            Enter at least 12 characters to download an encrypted seat key
            before signing. Keep the file for the successful registration.
            Losing your browser data without a backup can cost your stake.
          </p>
          <button
            disabled={
              working ||
              disabled ||
              (enabled && remote && !saved) ||
              (!!password && password.length < 12)
            }
            onClick={enroll}
          >
            {translate(zh, "Continue to MetaMask")}
          </button>
          <button
            disabled={working}
            className="quiet"
            onClick={() => dialog.current?.close()}
          >
            {translate(zh, "Cancel")}
          </button>
        </dialog>
      )}
    </>
  );
}
