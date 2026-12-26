import { createTestClient, http, type PrivateKeyAccount } from "viem";
import { app, chain, rpcUrl, remote } from "../deployment/deployment";
// Keys are held only in this tab. The guest also checks room, owner and action.
const signers = new Map<string, PrivateKeyAccount>();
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
export async function freshSigner() {
  if (remote) throw Error("Use manual signing on public networks");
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

export function revokeSigner(room: string, actor: string) {
  signers.delete(scope(room, actor));
}
export function rememberSigner(
  room: string,
  actor: string,
  signer: PrivateKeyAccount,
) {
  signers.set(scope(room, actor), signer);
}
