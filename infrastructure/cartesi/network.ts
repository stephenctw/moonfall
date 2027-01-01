import { inputBoxAbi, consensusAbi } from "./contracts.ts";
import { createCartesiClient } from "./client.ts";
import type { Game, Command } from "../../application/frontend/model";
import sessionActions from "../../application/session-actions.json";
import { rpc, walletFor } from "../wallet/client";
import {
  sessionFor,
  freshSigner,
  revokeSigner,
  rememberSigner,
} from "../sessions/signers";
import { track, inFlight } from "../wallet/transactions";
import { readArchive } from "./archive";
import { createWalletClient, http, stringToHex, type Address } from "viem";
import {
  app,
  chain,
  rpcUrl,
  remote,
  nodeUrl,
  operator,
  portal,
  token,
  inputBox,
} from "../deployment/deployment";
async function local(path: string, body: unknown) {
  const response = await fetch("/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
export async function inspect(
  game = "",
  cached?: Game,
  filters?: object,
  signal?: AbortSignal,
) {
  const query = filters ? "?" + JSON.stringify(filters) : undefined;
  if (!app) return local("inspect", { game, query });
  const data = await createCartesiClient(nodeUrl, app).inspect(
    query ?? game,
    signal,
  );
  if (game && data.settled === true)
    return readArchive(nodeUrl, app, data, cached);
  if (!game) {
    if (
      data.assets?.chain !== chain.id ||
      data.assets?.token !== token.toLowerCase() ||
      data.assets?.portal !== portal ||
      (operator && data.assets?.operator !== operator)
    )
      throw Error("Application token or network mismatch");
    data.now = Number((await rpc.getBlock()).timestamp);
  }
  return data;
}
export async function send(
  actor: string,
  command: Command,
  game?: Game,
  optIn = false,
) {
  if (!app) return local("play", { actor, command });
  const { action, game: id } = command;
  const label = action + " · " + id;
  if (inFlight(actor, label, command.turn))
    throw Error(
      "This action is already submitted. Wait for its InputBox status before retrying.",
    );
  if (action === "revoke") revokeSigner(id, actor);
  const wallet = await walletFor(actor);
  const enrolling = optIn && (action === "create" || action === "join");
  const fresh = enrolling ? await freshSigner(id, actor) : undefined;
  const signer =
    game?.id === id && sessionActions.includes(action)
      ? sessionFor(game, actor)
      : undefined;
  const input =
    action === "challenge" && game?.replay
      ? { ...command, replay: game.replay }
      : fresh
        ? { ...command, session: fresh.address.toLowerCase() }
        : signer
          ? { ...command, owner: actor }
          : command;
  const client = signer
    ? createWalletClient({
        chain,
        transport: http(rpcUrl),
      })
    : wallet;
  if (signer && remote) {
    const balance = await rpc.getBalance({ address: signer.address });
    const gas = await rpc
      .estimateContractGas({
        account: signer.address,
        address: inputBox,
        abi: inputBoxAbi,
        functionName: "addInput",
        args: [app, stringToHex(JSON.stringify(input))],
      })
      .catch(() => undefined);
    if (!gas || balance < gas * (await rpc.getGasPrice()) * 2n) {
      revokeSigner(id, actor);
      throw Error(
        "Session gas unavailable. Retry with MetaMask. The session stays registered until revoked or settled.",
      );
    }
  }
  const hash = await client.writeContract({
    account: signer ?? (actor as Address),
    address: inputBox,
    abi: inputBoxAbi,
    functionName: "addInput",
    args: [app, stringToHex(JSON.stringify(input))],
  });
  const tx = {
    hash,
    who: actor,
    label,
    turn: command.turn,
    stage: "Submitted",
  };
  await track(tx);
  if (fresh) rememberSigner(id, actor, fresh);
}
export async function consensus(g: Game) {
  if (!app || !g.result.status) return "";
  return finality(BigInt(g.result.index), BigInt(g.result.block));
}
export async function finality(index: bigint, block?: bigint) {
  if (!app) return "";
  const address = await rpc.readContract({
    address: app,
    abi: consensusAbi,
    functionName: "getOutputsMerkleRootValidator",
  });
  const abi = consensusAbi;
  if (
    block !== undefined &&
    (await rpc.readContract({
      address,
      abi,
      functionName: "wasInputFinalized",
      args: [app, index, block],
    }))
  )
    return "Finalized by Dave";
  const [epoch, lo, hi, tournament, staged, stagedAt] = await rpc.readContract({
    address,
    abi,
    functionName: "getCurrentSealedEpoch",
  });
  if (index < lo)
    return block === undefined ? "" : "Waiting for the output proof";
  if (index >= hi) return "Waiting for the input epoch to seal";
  if (staged) {
    const period = await rpc.readContract({
      address,
      abi,
      functionName: "getClaimStagingPeriod",
    });
    const remaining = stagedAt + period - (await rpc.getBlockNumber());
    return remaining > 0n
      ? "Epoch " + epoch + " · staging · " + remaining + " blocks remaining"
      : "Waiting for epoch acceptance";
  }
  const matches = await rpc.readContract({
    address: tournament,
    abi: consensusAbi,
    functionName: "getMatchCreatedCount",
  });
  return (
    "Epoch " +
    epoch +
    " · " +
    (matches ? "PRT dispute" : "Tournament open") +
    " · " +
    tournament
  );
}
