import { record, mined } from "../wallet/transactions";
import { useState } from "react";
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
        ? "Approval"
        : to === portal
          ? "Deposit"
          : to === inputBox
            ? "Withdrawal"
            : "Claim",
    stage: "Submitted",
  };
  record(tx);
  const receipt = await rpc.waitForTransactionReceipt({ hash });
  mined(tx, receipt);
  if (receipt.status !== "success") throw Error("Token transaction reverted");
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

async function claim(owner: Address, record: Withdrawal) {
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
  await submit(
    owner,
    app!,
    encodeFunctionData({ abi, functionName: "executeOutput", args }),
  );
  return "Claimed";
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
  const owner = who as Address;
  const withdrawals = lobby.withdrawals[who] || [];
  const available =
    BigInt(lobby.balances[who] || 0) * 10n ** 18n +
    BigInt(lobby.dust[who] || "0");
  const locked = lobby.locked;
  const deployer = lobby.assets?.operator === who;
  const profit = BigInt(lobby.profit || "0");
  const transfer = (deposit: boolean, revenue = false) =>
    run(async () => {
      show("");
      if (!/^\d{1,16}(\.\d{1,18})?$/.test(amount) || parseEther(amount) <= 0n)
        throw Error("Enter a positive CTSI amount");
      const value = parseEther(amount);
      await check();
      if (deposit) {
        await submit(
          owner,
          token,
          encodeFunctionData({
            abi,
            functionName: "approve",
            args: [portal, value],
          }),
        );
        await submit(
          owner,
          portal,
          encodeFunctionData({
            abi,
            functionName: "depositErc20Tokens",
            args: [token, app!, value, "0x"],
          }),
        );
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
      show("Mined. Check the rollup balance before retrying.");
    });
  return (
    <details className="funds">
      <summary>
        {realFunds ? "CTSI" : "Test CTSI"} · {formatEther(available)} available
        · {locked} locked
      </summary>
      <p>
        Provisional rollup balance. Claim withdrawals after finality. Deposits
        require approval and a separate Portal transaction.
      </p>
      <fieldset disabled={busy}>
        <label>
          Amount in {unit}
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <button onClick={() => transfer(true)}>Approve and deposit</button>
        <button onClick={() => transfer(false)}>Request withdrawal</button>
        {deployer && (
          <>
            <p>
              Deployer revenue · {formatEther(profit)} {unit}. Profit
              withdrawals always pay {who}.
            </p>
            <button disabled={!profit} onClick={() => transfer(false, true)}>
              Request profit withdrawal
            </button>
          </>
        )}
        {lobby.nonce > lobby.pageSize && (
          <div className="bar">
            <button
              disabled={!history}
              onClick={() => historyPage(history - 1)}
            >
              Newer
            </button>
            <button
              disabled={(history + 1) * lobby.pageSize >= lobby.nonce}
              onClick={() => historyPage(history + 1)}
            >
              Older
            </button>
          </div>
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
            Check and claim {record.profit ? "profit · " : ""}
            {formatEther(BigInt(record.amount))} CTSI · #{record.output}
          </button>
        ))}
      </fieldset>
      <p role="status">{message}</p>
    </details>
  );
}
