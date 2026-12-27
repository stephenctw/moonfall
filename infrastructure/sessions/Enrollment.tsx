import { remote, app, unit } from "../deployment/deployment";
import { useRef, useState } from "react";

export function Enrollment({
  disabled,
  submit,
  children,
  stake,
}: {
  disabled: boolean;
  submit: (optIn: boolean, password?: string) => void;
  children: React.ReactNode;
  stake: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, protect] = useState("");
  const [enabled, enable] = useState(false);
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
          onClose={() => protect("")}
          ref={dialog}
          aria-labelledby="sign-title"
        >
          <small>First game transaction</small>
          <h2 id="sign-title">Signing for this game</h2>
          <p>
            Registration{" "}
            {stake ? "locks " + stake + " " + unit : "is free of stakes"} and
            costs gas. If registration stays incomplete, stakes return after
            timeout. Gas is spent even then.
          </p>
          {!remote ? (
            <>
              <label className="opt-in">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => enable(e.target.checked)}
                />
                Auto-sign this game
              </label>
              <p>
                {enabled
                  ? "MetaMask registers a temporary key in this tab for this game. It signs role setup, moves, votes, victory checks and audits using local test gas. You choose your actions. Reload to stop using it or revoke in MetaMask."
                  : "Approve each transaction in MetaMask. You can choose again next game."}
              </p>
              <p>
                Withdrawals, challenges and new games always need your wallet.
              </p>
            </>
          ) : (
            <p>
              Approve each transaction in MetaMask. Auto-sign requires local
              Anvil test gas and is unavailable on public networks.
            </p>
          )}
          <label>
            Optional backup passphrase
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
            disabled={disabled || (!!password && password.length < 12)}
            onClick={() => {
              dialog.current?.close();
              submit(enabled && !remote, password);
            }}
          >
            Continue to MetaMask
          </button>
          <button className="quiet" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
        </dialog>
      )}
    </>
  );
}
