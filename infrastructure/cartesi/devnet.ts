import {
  createWalletClient,
  http,
  parseAbi,
  stringToHex,
  hexToString,
  toHex,
  type Address,
  type Hash,
} from "viem";
import {
  app,
  chain,
  inputBox,
  nodeUrl,
  rpcUrl,
} from "../deployment/deployment";
import { rpc } from "../wallet/client";
import { inputEvent } from "../wallet/transactions";
import { inspect } from "./network";
import type { Command, Game } from "../../application/frontend/model";

export type Move = { actor: string; command: Command };
const wallet = createWalletClient({ chain, transport: http(rpcUrl) });
async function checkLocal() {
  if (
    import.meta.env.MODE !== "devnet" ||
    !app ||
    chain.id !== 31337 ||
    !["127.0.0.1", "localhost"].includes(location.hostname) ||
    nodeUrl !== "http://127.0.0.1:6751" ||
    rpcUrl !== nodeUrl + "/anvil" ||
    (await rpc.getChainId()) !== 31337 ||
    !/^anvil/i.test(await rpc.request({ method: "web3_clientVersion" }))
  )
    throw Error("Bot play requires ./start devnet on localhost");
}
export async function localAccounts(capacity = 6) {
  await checkLocal();
  const accounts = (await wallet.getAddresses())
    .slice(0, capacity)
    .map((a) => a.toLowerCase());
  if (accounts.length !== capacity)
    throw Error("More unlocked Anvil accounts required");
  if (capacity === 9) return accounts;
  for (const who of accounts) {
    const lobby = await inspect("", undefined, { who });
    if (!(lobby.balances[who] >= 2500))
      throw Error("Insufficient mCTSI. Run ./start mock " + app);
  }

  return accounts;
}

async function notice(index: bigint, hash: Hash, signal: AbortSignal) {
  async function query(method: string) {
    const response = await fetch(nodeUrl + "/rpc", {
      method: "POST",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: { application: app, input_index: toHex(index) },
      }),
    });
    const { result } = await response.json();
    return result?.data;
  }
  for (let i = 0; i < 120; i++) {
    signal.throwIfAborted();
    const item = await query("cartesi_getInput");
    if (item) {
      if (BigInt(item.index) !== index || item.transaction_hash !== hash)
        throw Error("InputBox transaction mismatch");
      if (item.status === "ACCEPTED") {
        const outputs = await query("cartesi_listOutputs");
        const output = outputs?.[0];
        if (
          output?.decoded_data?.type === "Notice" &&
          BigInt(output.input_index) === index
        )
          return {
            epoch: Number(item.epoch_index),
            output: JSON.parse(hexToString(output.decoded_data.payload)),
          };
      } else if (!["NONE", "PENDING", "UNPROCESSED"].includes(item.status))
        throw Error("Input " + index + " · " + item.status);
    }
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  throw Error("Timed out waiting for Cartesi input " + index);
}

export async function submitMoves(
  batch: Move[],
  game: Game | undefined,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  await checkLocal();
  async function send({ actor, command }: Move) {
    signal.throwIfAborted();
    const input =
      command.action === "challenge"
        ? { ...command, replay: game?.replay }
        : command;
    // Local rooms share Anvil wallets. Keep concurrent tabs from submitting
    // the same account's next transaction at the same time.
    const write = () =>
      wallet.writeContract({
        account: actor as Address,
        address: inputBox,
        abi: parseAbi(["function addInput(address,bytes) returns(bytes32)"]),
        functionName: "addInput",
        args: [app!, stringToHex(JSON.stringify(input))],
      });
    const hash = navigator.locks
      ? await navigator.locks.request(
          "moonfall:anvil:" + actor,
          { signal },
          write,
        )
      : await write();
    const receipt = await rpc.waitForTransactionReceipt({
      hash,
      pollingInterval: 200,
      timeout: 30000,
    });
    const index = inputEvent(receipt)?.args.index;
    if (receipt.status !== "success" || index === undefined)
      throw Error("Missing InputBox receipt for " + hash);
    return {
      actor,
      command,
      hash,
      index,
      block: Number(receipt.blockNumber),
      gasWei: String(receipt.gasUsed * receipt.effectiveGasPrice),
    };
  }
  progress("Submitting " + batch[0].command.action + " to InputBox…");
  // Creation must be ordered ahead of all joins. Other seats use distinct accounts.
  const first =
    batch[0].command.action === "create" ? [await send(batch[0])] : [];
  const receipts = [
    ...first,
    ...(await Promise.all(batch.slice(first.length).map(send))),
  ].sort((a, b) => Number(a.index - b.index));
  progress("Waiting for Cartesi · input #" + receipts.at(-1)!.index);
  const results = await Promise.all(
    receipts.map(async (tx) => {
      const { epoch, output } = await notice(tx.index, tx.hash, signal);
      if (
        output.game !== tx.command.game ||
        output.actor !== tx.actor ||
        output.action !==
          (tx.command.action === "create" ? "join" : tx.command.action)
      )
        throw Error("Unexpected game notice");
      return { input: { ...tx, index: String(tx.index), epoch }, output };
    }),
  );
  return {
    game: await inspect(batch[0].command.game, game),
    inputs: results.map((r) => r.input),
    outputs: results.map((r) => r.output),
  };
}
