import { translate } from "../messages";
import { usePolling } from "../usePolling";
import { useChinese, localMessage } from "../Language";
import { inFlight } from "../../../infrastructure/wallet/transactions";
import { useEffect, useState } from "react";
import {
  encodeFunctionData,
  parseEther,
  formatEther,
  stringToHex,
  type Address,
} from "viem";
import {
  app,
  inputBox,
  portal,
  token,
  remote,
  realFunds,
  unit,
} from "../../../infrastructure/deployment/deployment";
import { type Lobby } from "../model";

import {
  abi,
  submit,
  check,
  claim,
  credit,
  l1Funds,
  type Withdrawal,
} from "../../../infrastructure/tokens/transfers";
function VoucherProgress({
  owner,
  item,
}: {
  owner: Address;
  item: Withdrawal;
}) {
  const zh = useChinese();
  const [text, display] = useState("Checking finality…");
  useEffect(() => {
    let active = true,
      timer: number;
    async function refresh() {
      let state;
      try {
        state = await claim(owner, item, true);
      } catch {
        state = "Proof unavailable. Check again later.";
      }
      if (!active) return;
      display(state);
      if (state !== "Already claimed")
        timer = window.setTimeout(refresh, 30000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [owner, item.output]);
  return (
    <p>
      {translate(zh, "Voucher")} #{item.output} ·{" "}
      {zh
        ? localMessage(text, zh)
        : text === "Already claimed"
          ? "Executed"
          : text}
    </p>
  );
}
export function Funds({
  lobby,
  who,
  busy,
  run,
  history,
  historyPage,
}: {
  history: number;
  historyPage: (n: number) => void;
  lobby: Lobby;
  who: string;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [amount, edit] = useState(""),
    [message, show] = useState("");
  const zh = useChinese();
  const owner = who as Address;
  const withdrawals = lobby.withdrawals[who] || [];
  const available = credit(lobby, who);
  const [l1, update] = useState<Awaited<ReturnType<typeof l1Funds>>>();
  const [open, toggle] = useState(false);
  const [version, refresh] = useState(0);
  usePolling(
    open ? owner + "/" + version : null,
    15000,
    () => l1Funds(owner),
    update,
    () => update(undefined),
  );
  const requested = /^\d{1,16}(\.\d{1,18})?$/.test(amount)
    ? parseEther(amount)
    : 0n;
  useEffect(() => {
    function fill(event: Event) {
      const panel = document.querySelector<HTMLDetailsElement>("#portal");
      if (!panel) return;
      edit((event as CustomEvent<string>).detail);
      show("");
      panel.open = true;
      panel.scrollIntoView({ block: "center" });
    }
    window.addEventListener("moonfall-topup", fill);
    return () => window.removeEventListener("moonfall-topup", fill);
  }, []);
  const approved = requested > 0n && l1?.allowance === requested;
  const locked = lobby.locked;
  const deployer = lobby.assets?.operator === who;
  const profit = BigInt(lobby.profit || "0");
  const transfer = (deposit: boolean, revenue = false) =>
    run(async () => {
      show("");
      if (requested <= 0n) throw Error("Enter a positive CTSI amount");
      const value = requested;
      if (inFlight(who, deposit ? "Deposit" : "Withdrawal"))
        throw Error(
          "A transfer is awaiting Cartesi. Check Wallet activity before submitting another.",
        );
      await check();
      if (deposit) {
        const latest = await l1Funds(owner);
        update(latest);
        if (latest.balance < value) throw Error("Insufficient L1 CTSI.");
        if (!approved) {
          if (latest.allowance !== value) {
            await submit(
              owner,
              token,
              encodeFunctionData({
                abi,
                functionName: "approve",
                args: [portal, value],
              }),
            );
          }
          show("Portal approved. Confirm the deposit to move CTSI to L2.");
          refresh((n) => n + 1);
          return;
        }
        if (latest.allowance !== value)
          throw Error("Allowance changed. Review the amount again.");
        await submit(
          owner,
          portal,
          encodeFunctionData({
            abi,
            functionName: "depositErc20Tokens",
            args: [token, app!, value, "0x"],
          }),
        );
        update(undefined);
        refresh((n) => n + 1);
      } else {
        if (revenue && !deployer) throw Error("Connect the deployer wallet");
        if (value > (revenue ? profit : available))
          throw Error("Amount exceeds available balance");
        const request = {
          version: 1,
          action: revenue ? "withdraw_profit" : "withdraw",
          amount: String(value),
          nonce: lobby.nonce,
        };
        await submit(
          owner,
          inputBox,
          encodeFunctionData({
            abi,
            functionName: "addInput",
            args: [app!, stringToHex(JSON.stringify(request))],
          }),
        );
      }
      edit("");
      show(
        deposit
          ? "Deposit mined on L1. Wait for the L2 balance to update before playing."
          : "Mined. Check the rollup balance before retrying.",
      );
    });
  return (
    <details
      className="funds"
      id="portal"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>
        {translate(zh, "Deposit or withdraw")}{" "}
        {realFunds ? "CTSI" : "Test CTSI"} · {formatEther(available)}{" "}
        {translate(zh, "available")} · {locked} {translate(zh, "locked")}
      </summary>
      <p>
        {translate(
          zh,
          "Provisional rollup balance. Claim withdrawals after finality. Deposits require approval and a separate Portal transaction.",
        )}
      </p>
      <p>
        {translate(zh, "L1 wallet")} · {l1 ? formatEther(l1.balance) : "…"}{" "}
        {unit} · {translate(zh, "Portal allowance")} ·{" "}
        {l1 ? formatEther(l1.allowance) : "…"}
      </p>
      <fieldset disabled={busy}>
        {!remote && l1?.balance === 0n && (
          <button
            onClick={() =>
              run(async () => {
                await check();
                await submit(
                  owner,
                  token,
                  encodeFunctionData({ abi, functionName: "faucet" }),
                );
                refresh((n) => n + 1);
              })
            }
          >
            {translate(zh, "Claim local test CTSI on L1 · once")}
          </button>
        )}
        <label>
          {translate(zh, "Amount in")} {unit}
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              edit(e.target.value);
              show("");
            }}
          />
        </label>
        <button
          disabled={!l1 || requested <= 0n || requested > l1.balance}
          onClick={() => transfer(true)}
        >
          {approved
            ? translate(zh, "2 · Deposit via Portal")
            : translate(zh, "1 · Approve Portal")}
        </button>
        {l1 && requested > l1.balance && (
          <p>{translate(zh, "Insufficient L1 balance for this deposit.")}</p>
        )}
        <button onClick={() => transfer(false)}>
          {translate(zh, "Request withdrawal")}
        </button>
        {deployer && (
          <>
            <p>
              {translate(zh, "Deployer revenue")} · {formatEther(profit)} {unit}
              . {translate(zh, "Profit withdrawals always pay")} {who}.
            </p>
            <button disabled={!profit} onClick={() => transfer(false, true)}>
              {translate(zh, "Request profit withdrawal")}
            </button>
          </>
        )}
        {lobby.nonce > lobby.pageSize && (
          <div className="bar">
            <button
              disabled={!history}
              onClick={() => historyPage(history - 1)}
            >
              {translate(zh, "Newer")}
            </button>
            <button
              disabled={(history + 1) * lobby.pageSize >= lobby.nonce}
              onClick={() => historyPage(history + 1)}
            >
              {translate(zh, "Older")}
            </button>
          </div>
        )}
        {open && withdrawals[0] && (
          <VoucherProgress owner={owner} item={withdrawals[0]} />
        )}
        {withdrawals.map((record) => (
          <button
            key={record.nonce}
            onClick={() =>
              run(async () => {
                show("");
                show(await claim(owner, record));
              })
            }
          >
            {translate(zh, "Check and claim")}{" "}
            {record.profit ? translate(zh, "profit · ") : ""}
            {formatEther(BigInt(record.amount))} CTSI · #{record.output}
          </button>
        ))}
      </fieldset>
      <p role="status">{localMessage(message, zh)}</p>
    </details>
  );
}
