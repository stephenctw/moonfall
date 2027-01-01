import {
  createWalletClient,
  formatEther,
  http,
  type Address,
  type LocalAccount,
} from "viem";
import { useState } from "react";
import { rpc, walletFor } from "../../../infrastructure/wallet/client";
import { track } from "../../../infrastructure/wallet/transactions";
import {
  chain,
  rpcUrl,
  remote,
} from "../../../infrastructure/deployment/deployment";
import {
  refundable,
  forgetGas,
} from "../../../infrastructure/sessions/signers";

export function returnValue(balance: bigint, price: bigint) {
  if (price <= 0n || balance <= 21000n * price)
    throw Error("Balance cannot cover the ETH transfer fee.");
  return balance - 21000n * price;
}
export function GasReturn({ who, busy }: { who: string; busy: boolean }) {
  const [working, set] = useState(false),
    [note, show] = useState("");
  const seats = refundable(who);
  if (!remote || (!seats.length && !note)) return null;
  async function recover(signer: LocalAccount) {
    set(true);
    show("");
    try {
      const to = who as Address,
        address = signer.address;
      await walletFor(who);
      const [balance, price, code, pending, latest] = await Promise.all([
        rpc.getBalance({ address }),
        rpc.getGasPrice(),
        rpc.getCode({ address: to }),
        rpc.getTransactionCount({ address, blockTag: "pending" }),
        rpc.getTransactionCount({ address }),
      ]);
      if (code && code !== "0x")
        throw Error(
          "Automatic returns only support ordinary ETH accounts. Use your gas wallet backup.",
        );
      if (pending !== latest)
        throw Error("Wait for pending gas wallet transactions.");
      const value = returnValue(balance, price);
      if (
        !window.confirm(
          [
            "Return unused gas on " + chain.name + "?",
            "From " + address,
            "To " + to,
            "Return " + formatEther(value) + " ETH",
            "Fee " + formatEther(balance - value) + " ETH",
            "This sends ETH immediately from the session wallet.",
          ].join("\n"),
        )
      )
        return;
      await walletFor(who);
      if (!refundable(who).some((s) => s.signer === signer))
        throw Error("Session is active.");
      const client = createWalletClient({
        chain,
        account: signer,
        transport: http(rpcUrl),
      });
      const hash = await client.sendTransaction({
        to,
        value,
        gas: 21000n,
        gasPrice: price,
        type: "legacy",
        nonce: latest,
      });
      await track({ hash, who, label: "Gas return", stage: "Submitted" });
      forgetGas(address);
      show("Returned " + formatEther(value) + " ETH to " + to);
    } catch (e) {
      show(
        e instanceof Error
          ? e.message
          : "Transfer failed. Check wallet activity.",
      );
    } finally {
      set(false);
    }
  }
  return (
    <details>
      <summary>Return unused session ETH</summary>
      <p>
        Only inactive signers in this tab appear here. Check registration has
        finished. Returning gas will leave this address unable to sign more
        moves. After closing this tab use the backup.
      </p>
      {seats.map(({ room, signer }) => (
        <button
          key={signer.address}
          disabled={busy || working}
          onClick={() => recover(signer)}
        >
          Review return · {room} · {signer.address.slice(0, 10)}
        </button>
      ))}
      <p role="status">{note}</p>
    </details>
  );
}
