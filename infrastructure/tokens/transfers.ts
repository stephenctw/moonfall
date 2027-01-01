import {
  addInput,
  getInputBox,
  wasOutputExecuted,
} from "../cartesi/contracts.ts";
import { createCartesiClient } from "../cartesi/client.ts";
import { track } from "../wallet/transactions";
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import {
  app,
  chain,
  inputBox,
  nodeUrl,
  portal,
  token,
  remote,
} from "../deployment/deployment";
import { type Lobby } from "../../application/frontend/model";
import { rpc, walletFor } from "../wallet/client";
import { finality } from "../cartesi/network";

export const abi = parseAbi([
  "function approve(address,uint256) returns(bool)",
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function faucet()",
  "function transfer(address,uint256) returns(bool)",
  "function decimals() view returns(uint8)",
  "function symbol() view returns(string)",
  "function isForeclosed() view returns(bool)",
  getInputBox,
  "function depositErc20Tokens(address,address,uint256,bytes)",
  addInput,
  "function Voucher(address,uint256,bytes)",
  wasOutputExecuted,
  "function executeOutput(bytes,(uint64 outputIndex,bytes32[] outputHashesSiblings))",
]);
export type Withdrawal = Lobby["withdrawals"][string][number];

export async function submit(account: Address, to: Address, data: Hex) {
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

export async function check() {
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
  const output = await createCartesiClient(nodeUrl, app!).getOutput(index);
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

export function credit(lobby: Lobby, who: string) {
  return (
    BigInt(lobby.balances[who] ?? 0) * 10n ** 18n +
    BigInt(lobby.dust[who] ?? "0")
  );
}

export async function l1Funds(owner: Address) {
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
