import {
  createPublicClient,
  createTestClient,
  type PrivateKeyAccount,
  createWalletClient,
  custom,
  parseAbi,
  http,
  hexToString,
  stringToHex,
  type Address,
  type EIP1193Provider,
} from "viem";
import {
  app,
  chain,
  rpcUrl,
  nodeUrl,
  remote,
  portal,
  token,
  inputBox,
} from "./deployment";
export { app };
export const demos = Array.from(
  { length: 6 },
  (_, i) => "0x" + String(i + 1).padStart(40, "0"),
);
export const name = (p: string) =>
  ["Rowan", "Iris", "Ash", "Sage", "Briar", "Elm"][demos.indexOf(p)] ||
  p?.slice(0, 6) + "…" + p?.slice(-4);
type MapText = Record<string, string>;
export type Room = {
  id: string;
  players: string[];
  pending: string[];
  deadline: number;
  stake: number;
  phase: string;
  status?: string;
  challenges: number;
};
export type Lobby = {
  now: number;
  profit: string;
  withdrawals: Record<
    string,
    {
      nonce: number;
      amount: string;
      output: number;
      input: number;
      profit: boolean;
    }[]
  >;
  dust: MapText;
  assets?: { chain: number; operator: string; token: string; portal: string };
  games: Room[];
  balances: Record<string, number>;
  initial: number;
};
export type Game = {
  id: string;
  moderator: string;
  fee: number;
  stake: number;
  keys: MapText;
  sessions?: MapText;
  phase: string;
  deadline: number;
  due: number;
  round_deadline: number;
  capped: boolean;
  pending: string[];
  at_risk: Record<string, number>;
  turn: number;
  round: number;
  alive: string[];
  roles: MapText;
  confirmed: string[];
  commitments: MapText;
  interruption: { missing?: string };
  votes: MapText;
  moves: MapText;
  candidates: string[];
  victim: string;
  revealed: MapText;
  challenges: string[];
  history: {
    time: number;
    turn: number;
    actor: string;
    action: string;
    value: string | { target: string };
  }[];
  result: {
    timeout?: "round" | "turn";
    missing?: string;
    pending?: string[];
    penalties?: Record<string, number>;
    deadline?: number;
    status?: string;
    winner: string;
    payouts: Record<string, number>;
    violations?: {
      reason: string;
      actor: string;
      expected?: string;
      actual?: string;
    }[];
    roles?: MapText;
    settled?: boolean;
    index: number;
    block: number;
  };
};
export const rpc = createPublicClient({
  chain,
  transport: http(rpcUrl),
});
export const provider = (window as Window & { ethereum?: EIP1193Provider })
  .ethereum;
export async function connect() {
  if (!provider) throw Error("Install MetaMask first");
  const [who] = await provider.request({ method: "eth_requestAccounts" });
  return who.toLowerCase();
}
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
export async function inspect(game = "") {
  if (!app) return local("inspect", { game });
  const res = await fetch(nodeUrl + "/inspect/" + app, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: game,
  });
  const { reports } = await res.json();
  if (!reports?.length) throw Error("Waiting for the Cartesi node");
  const data = JSON.parse(hexToString(reports[0].payload));
  if (!game) {
    if (
      data.assets?.chain !== chain.id ||
      data.assets?.token !== token.toLowerCase() ||
      data.assets?.portal !== portal
    )
      throw Error("Application token or network mismatch");
    data.now = Number((await rpc.getBlock()).timestamp);
  }
  return data;
}
// Keys are held only in this tab. The guest also checks room, owner and action.
const signers = new Map<string, PrivateKeyAccount>();
const scope = (game: string, actor: string) => [app, game, actor].join("/");
export function sessionFor(g: Game, actor: string) {
  const signer = signers.get(scope(g.id, actor));
  return signer && g.sessions?.[actor] === signer.address.toLowerCase()
    ? signer
    : undefined;
}
export function discardClosedSessions(games: Room[]) {
  const closed = new Set(
    games.filter((g) => g.phase === "closed").map((g) => g.id),
  );
  for (const key of signers.keys())
    if (closed.has(key.split("/")[1])) signers.delete(key);
}
async function freshSigner() {
  if (remote) throw Error("Use manual signing on Sepolia");
  const { generatePrivateKey, privateKeyToAccount } =
    await import("viem/accounts");
  const signer = privateKeyToAccount(generatePrivateKey());
  // Local Anvil test gas only. Never fund the session from a player's wallet.
  const anvil = createTestClient({
    chain,
    mode: "anvil",
    transport: http(rpcUrl),
  });
  await anvil.setBalance({ address: signer.address, value: 10n ** 16n });
  return signer;
}
type Command = {
  game: string;
  action: string;
  version: number;
  turn?: number;
  stake: number;
  fee: number;
  value: unknown;
};
export async function walletFor(actor: string) {
  if (!provider) throw Error("Connect MetaMask first");
  const wallet = createWalletClient({
    chain,
    transport: custom(provider),
  });
  if ((await wallet.getChainId()) !== chain.id) {
    try {
      await wallet.switchChain({ id: chain.id });
    } catch (err) {
      if ((err as { code?: number }).code !== 4902) throw err;
      await wallet.addChain({
        chain: {
          ...chain,
          rpcUrls: { default: { http: [rpcUrl] } },
        },
      });
    }
  }
  if (
    (await wallet.getChainId()) !== chain.id ||
    (await rpc.getChainId()) !== chain.id
  )
    throw Error("Wrong network");
  const [current] = await provider.request({ method: "eth_accounts" });
  if (current?.toLowerCase() !== actor)
    throw Error("Reconnect the selected wallet");
  return wallet;
}
export async function send(
  actor: string,
  command: Command,
  game?: Game,
  optIn = false,
) {
  if (!app) return local("play", { actor, command });
  const wallet = await walletFor(actor);
  const { action, game: id } = command;
  const key = scope(id, actor);
  if (action === "revoke") signers.delete(key);
  const enrolling = optIn && (action === "create" || action === "join");
  const fresh = enrolling ? await freshSigner() : undefined;
  const signer =
    game?.id === id &&
    [
      "deal",
      "confirm",
      "move",
      "kill",
      "commit",
      "vote",
      "reveal",
      "audit",
    ].includes(action)
      ? sessionFor(game, actor)
      : undefined;
  const input = fresh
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
  const hash = await client.writeContract({
    account: signer ?? (actor as Address),
    address: inputBox,
    abi: parseAbi(["function addInput(address,bytes) returns(bytes32)"]),
    functionName: "addInput",
    args: [app, stringToHex(JSON.stringify(input))],
  });
  const receipt = await rpc.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw Error("Transaction reverted");
  if (fresh) signers.set(key, fresh);
}
export async function consensus(g: Game) {
  if (!app || !g.result.status) return "";
  const address = await rpc.readContract({
    address: app,
    abi: parseAbi([
      "function getOutputsMerkleRootValidator() view returns(address)",
    ]),
    functionName: "getOutputsMerkleRootValidator",
  });
  const abi = parseAbi([
    "function wasInputFinalized(address,uint256,uint256) view returns(bool)",
    "function getCurrentSealedEpoch() view returns(uint256,uint256,uint256,address,bool,uint256,bytes32,bytes32)",
  ]);
  const index = BigInt(g.result.index);
  if (
    await rpc.readContract({
      address,
      abi,
      functionName: "wasInputFinalized",
      args: [app, index, BigInt(g.result.block)],
    })
  )
    return "Finalized by Dave";
  const [epoch, lo, hi, tournament, staged] = await rpc.readContract({
    address,
    abi,
    functionName: "getCurrentSealedEpoch",
  });
  if (index < lo || index >= hi) return "Waiting for epoch";
  const matches = await rpc.readContract({
    address: tournament,
    abi: parseAbi(["function getMatchCreatedCount() view returns(uint256)"]),
    functionName: "getMatchCreatedCount",
  });
  return (
    "Epoch " +
    epoch +
    " · " +
    (staged ? "Result staged" : matches ? "PRT dispute" : "Tournament open") +
    " · " +
    tournament
  );
}
