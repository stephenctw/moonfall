import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Read only public deployment fields. Never source .env or export it to child processes.
function fields(network, env = process.env, path = ".env") {
  if (!["testnet", "mainnet"].includes(network))
    throw Error("Choose testnet or mainnet");
  let file = {};
  try {
    file = parseEnv(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw Error("Cannot read deployment .env");
  }
  const prefix = network.toUpperCase() + "_";
  const value = (key) => env[prefix + key] ?? file[prefix + key] ?? "";
  return value;
}

export function releaseSettings(network, env = process.env, path = ".env") {
  const value = fields(network, env, path);
  return {
    tag: value("RELEASE"),
    hash: value("MACHINE_HASH"),
    repository: value("REPOSITORY") || "stephenctw/moonfall",
  };
}

export function settings(network, env = process.env, path = ".env") {
  const value = fields(network, env, path);
  return {
    operator: value("OPERATOR"),
    app: value("APP"),
    node: value("NODE_URL"),
    rpc: env.VITE_RPC_URL ?? value("RPC_URL"),
    chat: env.VITE_CHAT_URL ?? value("CHAT_URL"),
  };
}

export function deployOptions(network, config, args) {
  const buildOnly = args.at(-1) === "--build-only";
  const params = buildOnly ? args.slice(0, -1) : args;
  if (
    params.length > 1 ||
    (params[0]?.startsWith("--") && params[0] !== "--resume")
  )
    throw Error(
      "Usage: ./start deploy NETWORK [OPERATOR | --resume] [--build-only]",
    );
  if (params[0] === "--resume") return { resume: true, buildOnly };
  const operator = params[0] ?? config.operator;
  if (!operator)
    throw Error(
      `Set ${network.toUpperCase()}_OPERATOR in .env or pass the public operator address. Run ./start env to create .env.`,
    );
  return { operator, buildOnly };
}
