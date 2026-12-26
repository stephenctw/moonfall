import { isAddress, type Address } from "viem";
import { foundry, mainnet, sepolia } from "viem/chains";
import networks from "../tokens/networks.json";
import devnet from "../tokens/assets.json";

const env = import.meta.env;
export const app = env.VITE_APP as Address | undefined;
const chainId = Number(env.VITE_CHAIN_ID || foundry.id);
export const realFunds = chainId === mainnet.id;
export const chain = realFunds
  ? mainnet
  : chainId === sepolia.id
    ? sepolia
    : foundry;
export const remote = chain.id !== foundry.id;
export const unit = realFunds ? "CTSI" : "test CTSI";
export const nodeUrl = (env.VITE_NODE_URL || "http://127.0.0.1:6751").replace(
  /\/$/,
  "",
);
export const rpcUrl =
  env.VITE_RPC_URL ||
  (remote ? chain.rpcUrls.default.http[0] : nodeUrl + "/anvil");
export const inputBox = networks.inputBox as Address;
export const portal = networks.portal as Address;
export const token = (
  realFunds
    ? networks.mainnet.token
    : remote
      ? networks.testnet.token
      : devnet.token
) as Address;
export const chatUrl = remote
  ? (env.VITE_CHAT_URL || "wss://" + location.host + "/chat").replace(
      /\/+$/,
      "",
    )
  : "ws://127.0.0.1:" + (Number(location.port) + 100);
export const operator = remote ? env.VITE_OPERATOR?.toLowerCase() : undefined;
if (app && !isAddress(app)) throw Error("Invalid application address");
if (chain.id !== chainId) throw Error("Unsupported network");
if (realFunds && !isAddress(operator || ""))
  throw Error("Missing mainnet operator");
if (
  remote &&
  (!app ||
    ![nodeUrl, rpcUrl].every((url) => url.startsWith("https://")) ||
    (chatUrl && !chatUrl.startsWith("wss://")))
)
  throw Error(
    "Public networks require an application, HTTPS endpoints and optional WSS chat.",
  );
