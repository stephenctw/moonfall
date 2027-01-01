import { createCartesiClient } from "./client.ts";
import { hexToString, sha256, stringToHex } from "viem";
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
    const output = await createCartesiClient(base, application).getOutput(
      receipt.output,
    );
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
