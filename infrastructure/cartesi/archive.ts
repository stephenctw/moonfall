import { hexToString, sha256, stringToHex, toHex } from "viem";
import type { Game } from "../../application/frontend/model";

type Receipt = {
  id: string;
  settled: true;
  output: number;
  digest: string;
  challenges: string[];
};

// Only the currently viewed archive needs a replay. Lobby polls never fetch it.
export async function readArchive(
  base: string,
  application: string,
  receipt: Receipt,
  cached?: Game,
): Promise<Game> {
  let replay = cached?.id === receipt.id ? cached.replay : undefined;
  if (!replay) {
    const response = await fetch(base + "/rpc", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "cartesi_getOutput",
        params: { application, output_index: toHex(BigInt(receipt.output)) },
      }),
    });
    const { result } = await response.json();
    const output = result?.data;
    if (
      output?.decoded_data?.type !== "Notice" ||
      BigInt(output.index) !== BigInt(receipt.output)
    )
      throw Error("Waiting for the settlement notice");
    replay = JSON.parse(hexToString(output.decoded_data.payload)).replay;
  }
  if (
    typeof replay !== "string" ||
    sha256(stringToHex(replay)).slice(2) !== receipt.digest
  )
    throw Error("Replay does not match this settlement");
  const game = JSON.parse(replay);
  if (game.id !== receipt.id || game.phase !== "closed")
    throw Error("Unexpected settlement");
  return {
    ...game,
    challenges: receipt.challenges,
    pending: [],
    at_risk: {},
    sessions: {},
    replay,
  };
}
