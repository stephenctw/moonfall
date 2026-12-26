import { build, preview } from "vite";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  unlinkSync,
  mkdirSync,
  renameSync,
  existsSync,
} from "node:fs";
import { resolve } from "node:path";
import { http, createPublicClient, hexToString, isAddress } from "viem";
import { chainFor, planFor, checkChain } from "./protocol.mjs";
const [command, name, arg, nodeURL, extra] = process.argv.slice(2);
const readJSON = (path) => JSON.parse(readFileSync(path, "utf8"));
const save = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const root = resolve(".moonfall", name || "");
const latest = root + "/latest.json";
const run = (cli, args, opts = {}) =>
  execFileSync(cli, args, { stdio: "inherit", ...opts });
function load() {
  if (!existsSync(latest))
    throw Error(
      "Build first with ./start deploy " + name + " 0xOPERATOR --build-only",
    );
  const plan = readJSON(latest);
  if (
    !plan.hash ||
    JSON.stringify(plan) !==
      JSON.stringify(planFor(name, plan.assets.operator, plan.hash))
  )
    throw Error("Rebuild this network profile before continuing");
  const dir = root + "/" + plan.hash;
  if (
    !existsSync(dir + "/snapshot.tar.gz") ||
    JSON.stringify(readJSON(dir + "/manifest.json")) !== JSON.stringify(plan)
  )
    throw Error("Missing snapshot or inconsistent manifest");
  return plan;
}
function snapshot(operator) {
  const { assets } = planFor(name, operator);
  console.log("Building guest with immutable settings", assets);
  const path = "backend/deployment.json";
  writeFileSync(path, JSON.stringify(assets), { flag: "wx" });
  try {
    run("cartesi", ["build"], {
      env: { ...process.env, PATH: process.env.MOONFALL_SDK_PATH },
    });
  } finally {
    unlinkSync(path);
  }
  // Hash the stored snapshot in the same emulator generation as the validator.
  const result = execFileSync(
    "docker",
    [
      "run",
      "--rm",
      "--network",
      "none",
      "--entrypoint",
      "sh",
      "-v",
      resolve(".cartesi/image") + ":/image:ro",
      "cartesi/rollups-runtime:0.12.0-beta.1",
      "-c",
      "cartesi-machine --load=/image --initial-hash --max-mcycle=99999999999 2>&1",
    ],
    { encoding: "utf8" },
  );
  const hash = result.match(/^\d+: (0x[a-f0-9]{64})$/m)?.[1];
  if (!hash) throw Error("Missing machine hash");
  const plan = planFor(name, operator, hash);
  const location = root + "/" + hash;
  mkdirSync(location, { recursive: true });
  const archive = location + "/snapshot.tar.gz";
  run("tar", ["-czf", archive + ".tmp", "-C", ".cartesi/image", "."]);
  renameSync(archive + ".tmp", archive);
  save(location + "/manifest.json", plan);
  save(latest + ".tmp", plan);
  renameSync(latest + ".tmp", latest);
  console.log("Validator snapshot", archive);
  return plan;
}
async function site(plan, app, url) {
  if (!isAddress(app || "") || !url)
    throw Error("Usage: ./start site NETWORK APP HTTPS_NODE");
  const chain = chainFor(plan);
  const endpoint = process.env.VITE_RPC_URL || chain.rpcUrls.default.http[0];
  for (const raw of [url, endpoint]) {
    const u = new URL(raw);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.hash ||
      (raw === url && u.search)
    )
      throw Error("Use public HTTPS endpoints only");
  }
  if (
    process.env.VITE_CHAT_URL &&
    !process.env.VITE_CHAT_URL.startsWith("wss://")
  )
    throw Error("Chat requires WSS");
  const rpc = createPublicClient({ chain, transport: http(endpoint) });
  const result = await checkChain(rpc, plan);
  if (!result.exists || result.app.toLowerCase() !== app.toLowerCase())
    throw Error("Application does not match the latest network build");
  const base = url.replace(/\/+$/, "");
  const res = await fetch(base + "/inspect/" + app, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: "?{}",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Node inspection failed: " + res.status);
  const data = JSON.parse(hexToString((await res.json()).reports[0].payload));
  if (!Object.entries(plan.assets).every(([k, v]) => data.assets?.[k] === v))
    throw Error("Wrong guest configuration");
  const outDir = root + "/" + plan.hash + "/site";
  run(
    "npm",
    [
      "run",
      "build",
      "--prefix",
      "frontend",
      "--",
      "--outDir",
      outDir,
      "--emptyOutDir",
    ],
    {
      env: {
        ...process.env,
        VITE_CHAIN_ID: String(chain.id),
        VITE_APP: app,
        VITE_NODE_URL: base,
        VITE_RPC_URL: endpoint,
        VITE_OPERATOR: plan.assets.operator,
        VITE_CHAT_URL: process.env.VITE_CHAT_URL || "",
      },
    },
  );
  save(outDir + "/deployment.json", { ...plan, ...result });
  console.log("Serve only this directory over HTTPS:", outDir);
}
async function main() {
  if (!["testnet", "mainnet"].includes(name) || extra)
    throw Error("Choose testnet or mainnet");
  if (command === "site") return site(load(), arg, nodeURL);
  if (command !== "deploy" || !arg || (nodeURL && nodeURL !== "--build-only"))
    throw Error(
      "Usage: ./start deploy NETWORK OPERATOR [--build-only] or NETWORK --resume",
    );
  const plan = arg === "--resume" ? load() : snapshot(arg);
  console.log(plan);
  const config = {
    root: resolve("frontend/deploy"),
    configFile: false,
    envFile: false,
    publicDir: false,
    define: { __MOONFALL_PLAN__: JSON.stringify(plan) },
    build: { outDir: root + "/wallet", emptyOutDir: true },
    preview: { host: "127.0.0.1", port: 5175, strictPort: true },
  };
  await build(config);
  if (nodeURL !== "--build-only") {
    const server = await preview(config);
    server.printUrls();
    console.log(
      "Open the local deployment page with MetaMask. Ctrl+C stops the server.",
    );
  }
}
main().catch((e) => {
  console.error(e.shortMessage || e.message);
  process.exitCode = 1;
});
