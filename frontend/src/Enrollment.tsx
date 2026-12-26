import { remote } from "./deployment";
import { useState } from "react";
import { app } from "./network";

export function Enrollment({
  disabled,
  submit,
  children,
}: {
  disabled: boolean;
  submit: (optIn: boolean) => void;
  children: React.ReactNode;
}) {
  const [enabled, enable] = useState(false);
  return (
    <>
      {app && !remote && (
        <>
          <label className="opt-in">
            <input
              type="checkbox"
              checked={enabled}
              disabled={disabled}
              onChange={(e) => enable(e.target.checked)}
            />
            Auto-sign this game
          </label>
          <p>
            {enabled
              ? "Approve once in MetaMask. A temporary key in this tab signs gameplay, including role setup and reveals, using local test gas. You still choose your moves."
              : "Confirm each transaction in MetaMask."}
          </p>
        </>
      )}
      <button
        disabled={disabled}
        onClick={() => {
          submit(enabled);
          enable(false);
        }}
      >
        {children}
      </button>
    </>
  );
}
