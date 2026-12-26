import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type EIP1193Provider,
} from "viem";
import { chain, rpcUrl } from "../deployment/deployment";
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
