import { useChinese, localMessage } from "../../application/frontend/Language";
import { track, inFlight } from "../wallet/transactions";
import { useEffect, useState } from "react";
import {
  encodeFunctionData,
  parseAbi,
  parseEther,
  formatEther,
  stringToHex,
  toHex,
  type Address,
  type Hex,
} from "viem";
import {
  app,
  chain,
  inputBox,
  nodeUrl,
  portal,
  token,
  remote,
  realFunds,
  unit,
} from "../deployment/deployment";
import { type Lobby } from "../../application/frontend/model";
import { rpc, walletFor } from "../wallet/client";
import { finality } from "../cartesi/network";

const abi = parseAbi([
  "function approve(address,uint256) returns(bool)",
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function faucet()",
  "function transfer(address,uint256) returns(bool)",
  "function decimals() view returns(uint8)",
  "function symbol() view returns(string)",
  "function isForeclosed() view returns(bool)",
  "function getInputBox() view returns(address)",
  "function depositErc20Tokens(address,address,uint256,bytes)",
  "function addInput(address,bytes) returns(bytes32)",
  "function Voucher(address,uint256,bytes)",
  "function wasOutputExecuted(uint256) view returns(bool)",
  "function executeOutput(bytes,(uint64 outputIndex,bytes32[] outputHashesSiblings))",
]);
type Withdrawal = Lobby["withdrawals"][string][number];

async function submit(account: Address, to: Address, data: Hex) {
  const wallet = await walletFor(account);
  const gas = await rpc.estimateGas({ account, to, data });
  const hash = await wallet.sendTransaction({
    account,
    to,
    data,
    gas: (gas * 12n) / 10n,
  });
  const tx = {
    hash,
    who: account,
    label:
      to === token
        ? data === encodeFunctionData({ abi, functionName: "faucet" })
          ? "Test faucet"
          : "Approval"
        : to === portal
          ? "Deposit"
          : to === inputBox
            ? "Withdrawal"
            : "Claim",
    stage: "Submitted",
  };
  await track(tx);
}

async function check() {
  if (!app || (await rpc.getChainId()) !== chain.id) throw Error("Wrong chain");
  const box = await rpc.readContract({
    address: app,
    abi,
    functionName: "getInputBox",
  });
  if (
    box.toLowerCase() !== inputBox.toLowerCase() ||
    !(await rpc.getCode({ address: portal }))
  )
    throw Error("Unexpected Cartesi deployment");
  if (
    await rpc.readContract({ address: app, abi, functionName: "isForeclosed" })
  )
    throw Error("Application is foreclosed");
  const symbol = await rpc.readContract({
    address: token,
    abi,
    functionName: "symbol",
  });
  const decimals = await rpc.readContract({
    address: token,
    abi,
    functionName: "decimals",
  });
  if (symbol !== (remote ? "CTSI" : "mCTSI") || decimals !== 18)
    throw Error("Unexpected token");
}

export async function claim(
  owner: Address,
  record: Withdrawal,
  preview = false,
) {
  await check();
  const index = BigInt(record.output);
  if (
    await rpc.readContract({
      address: app!,
      abi,
      functionName: "wasOutputExecuted",
      args: [index],
    })
  )
    return "Already claimed";
  const response = await fetch(nodeUrl + "/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "cartesi_getOutput",
      params: { application: app, output_index: toHex(index) },
    }),
  });
  const { result, error } = await response.json();
  if (error) throw Error(error.message);
  const output = result.data;
  const transfer = encodeFunctionData({
    abi,
    functionName: "transfer",
    args: [owner, BigInt(record.amount)],
  });
  const expected = encodeFunctionData({
    abi,
    functionName: "Voucher",
    args: [token, 0n, transfer],
  });
  if (
    BigInt(output.index) !== index ||
    BigInt(output.input_index) !== BigInt(record.input) ||
    output.raw_data.toLowerCase() !== expected.toLowerCase()
  )
    throw Error("Withdrawal does not match the voucher");
  // The node can publish siblings before Dave accepts the epoch.
  const pending = await finality(BigInt(record.input));
  if (pending) return "Voucher issued · " + pending;
  const siblings = output.output_hashes_siblings;
  if (!siblings?.length) return "Voucher issued · Waiting for the output proof";
  const args = [
    expected,
    { outputIndex: index, outputHashesSiblings: siblings },
  ] as const;
  await rpc.simulateContract({
    account: owner,
    address: app!,
    abi,
    functionName: "executeOutput",
    args,
  });
  if (preview) return "Ready to claim";
  await submit(
    owner,
    app!,
    encodeFunctionData({ abi, functionName: "executeOutput", args }),
  );
  return "Claimed";
}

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
      {zh ? "憑證" : "Voucher"} #{item.output} ·{" "}
      {zh
        ? localMessage(text, zh)
        : text === "Already claimed"
          ? "Executed"
          : text}
    </p>
  );
}
export function credit(lobby: Lobby, who: string) {
  return (
    BigInt(lobby.balances[who] ?? 0) * 10n ** 18n +
    BigInt(lobby.dust[who] ?? "0")
  );
}

async function l1Funds(owner: Address) {
  const [balance, allowance] = await Promise.all([
    rpc.readContract({
      address: token,
      abi,
      functionName: "balanceOf",
      args: [owner],
    }),
    rpc.readContract({
      address: token,
      abi,
      functionName: "allowance",
      args: [owner, portal],
    }),
  ]);
  return { balance, allowance };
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
  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = () =>
      l1Funds(owner)
        .then((v) => {
          if (active) update(v);
        })
        .catch(() => {
          if (active) update(undefined);
        });
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [open, owner, version]);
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
        {zh ? "存入或提領" : "Deposit or withdraw"}{" "}
        {realFunds ? "CTSI" : "Test CTSI"} · {formatEther(available)}{" "}
        {zh ? "可用" : "available"} · {locked} {zh ? "已鎖定" : "locked"}
      </summary>
      <p>
        {zh
          ? "此為暫定餘額。最終確認後才能領取。存入須先授權，再透過 Portal 送出另一筆交易。"
          : "Provisional rollup balance. Claim withdrawals after finality. Deposits require approval and a separate Portal transaction."}
      </p>
      <p>
        {zh ? "L1 錢包" : "L1 wallet"} · {l1 ? formatEther(l1.balance) : "…"}{" "}
        {unit} · {zh ? "Portal 授權額度" : "Portal allowance"} ·{" "}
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
            {zh
              ? "領取本機 L1 測試 CTSI · 限一次"
              : "Claim local test CTSI on L1 · once"}
          </button>
        )}
        <label>
          {zh ? "金額單位" : "Amount in"} {unit}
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
            ? zh
              ? "2 · 透過 Portal 存入"
              : "2 · Deposit via Portal"
            : zh
              ? "1 · 授權 Portal"
              : "1 · Approve Portal"}
        </button>
        {l1 && requested > l1.balance && (
          <p>
            {zh
              ? "L1 餘額不足，無法存入此金額。"
              : "Insufficient L1 balance for this deposit."}
          </p>
        )}
        <button onClick={() => transfer(false)}>
          {zh ? "申請提領" : "Request withdrawal"}
        </button>
        {deployer && (
          <>
            <p>
              {zh ? "部署者收益" : "Deployer revenue"} · {formatEther(profit)}{" "}
              {unit}. {zh ? "收益僅能提領至" : "Profit withdrawals always pay"}{" "}
              {who}.
            </p>
            <button disabled={!profit} onClick={() => transfer(false, true)}>
              {zh ? "申請提領平台收益" : "Request profit withdrawal"}
            </button>
          </>
        )}
        {lobby.nonce > lobby.pageSize && (
          <div className="bar">
            <button
              disabled={!history}
              onClick={() => historyPage(history - 1)}
            >
              {zh ? "較新" : "Newer"}
            </button>
            <button
              disabled={(history + 1) * lobby.pageSize >= lobby.nonce}
              onClick={() => historyPage(history + 1)}
            >
              {zh ? "較舊" : "Older"}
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
            {zh ? "檢查並領取" : "Check and claim"}{" "}
            {record.profit ? (zh ? "收益 · " : "profit · ") : ""}
            {formatEther(BigInt(record.amount))} CTSI · #{record.output}
          </button>
        ))}
      </fieldset>
      <p role="status">{localMessage(message, zh)}</p>
    </details>
  );
}
