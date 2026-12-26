import { isAddress, type Address } from "viem";
import { foundry, sepolia } from "viem/chains";

const env = import.meta.env;
export const app = env.VITE_APP as Address | undefined;
export const remote = env.VITE_CHAIN_ID === "11155111";
export const chain = remote ? sepolia : foundry;
export const nodeUrl = (env.VITE_NODE_URL || "http://127.0.0.1:6751").replace(
  /\/$/,
  "",
);
export const rpcUrl =
  env.VITE_RPC_URL ||
  (remote ? sepolia.rpcUrls.default.http[0] : nodeUrl + "/anvil");
export const inputBox = "0xEbE915623f5887426C23C89fbD1de5c497e0e08E";
export const portal = "0x42a32b3bb9d7bb2c804d5a4341a202cf7d385f35";
export const token = remote
  ? "0xdfC2e94264261a1F9d2a754Cf20055Bc6287AE5b"
  : "0x700b6a60ce7eaaea56f065753d8dcb9653dbad35";
export const chatUrl = remote
  ? env.VITE_CHAT_URL
  : "ws://127.0.0.1:" + (Number(location.port) + 100);
if (app && !isAddress(app)) throw Error("Invalid application address");
if (env.VITE_CHAIN_ID && Number(env.VITE_CHAIN_ID) !== chain.id)
  throw Error("Unsupported network");
if (
  remote &&
  (!app ||
    ![nodeUrl, rpcUrl].every((url) => url.startsWith("https://")) ||
    (chatUrl && !chatUrl.startsWith("wss://")))
)
  throw Error(
    "Sepolia needs an application, HTTPS endpoints and optional WSS chat.",
  );
