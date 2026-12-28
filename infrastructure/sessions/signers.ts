import { createTestClient, http, type LocalAccount } from "viem";
import { app, chain, rpcUrl, remote } from "../deployment/deployment";
// Keys are held only in this tab. The guest also checks room, owner and action.
const signers = new Map<string, LocalAccount>();
const scope = (game: string, actor: string) => [app, game, actor].join("/");
export function sessionFor(
  g: { id: string; sessions?: Record<string, string> },
  actor: string,
) {
  const signer = signers.get(scope(g.id, actor));
  return signer && g.sessions?.[actor] === signer.address.toLowerCase()
    ? signer
    : undefined;
}
export function storedRooms() {
  const ids = new Set<string>();
  for (const key of Object.keys(localStorage)) {
    const [type, application, room] = key.split("/");
    if (
      type === "moonfall" &&
      application === (app || "") &&
      /^[a-z0-9-]{1,32}$/.test(room)
    )
      ids.add(room);
  }
  return Array.from(ids);
}
export function discardRoom(id: string) {
  for (const key of signers.keys())
    if (key.split("/")[1] === id) signers.delete(key);
  for (const key of Object.keys(localStorage)) {
    const [type, application, room] = key.split("/");
    if (
      (type === "moonfall" || type === "moonfall-setup") &&
      application === (app || "") &&
      room === id
    )
      localStorage.removeItem(key);
  }
}
// This tab can return unused gas even after registration fails or a session is revoked.
type GasSeat = { room: string; who: string; signer: LocalAccount };
const gasSeats = new Map<string, GasSeat>();
export function keepGasSeat(room: string, who: string, signer: LocalAccount) {
  if (remote) gasSeats.set(signer.address, { room, who, signer });
}
export function refundable(who: string) {
  return [...gasSeats.values()].filter(
    (r) => r.who === who && signers.get(scope(r.room, who)) !== r.signer,
  );
}
export function forgetGas(address: string) {
  gasSeats.delete(address);
}
const prepared = new Map<string, LocalAccount>();
export function discardPrepared(room: string, who: string) {
  prepared.delete(scope(room, who));
}
export function preparePublic(room: string, who: string, signer: LocalAccount) {
  keepGasSeat(room, who, signer);
  prepared.set(scope(room, who), signer);
}
export async function freshSigner(room: string, who: string) {
  if (remote) {
    const signer = prepared.get(scope(room, who));
    prepared.delete(scope(room, who));
    if (!signer) throw Error("Prepare a funded session for this game first.");
    return signer;
  }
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

export function retireRoom(id: string) {
  for (const key of signers.keys())
    if (key.split("/")[1] === id) signers.delete(key);
}
export function revokeSigner(room: string, actor: string) {
  signers.delete(scope(room, actor));
}
export function rememberSigner(
  room: string,
  actor: string,
  signer: LocalAccount,
) {
  signers.set(scope(room, actor), signer);
}
