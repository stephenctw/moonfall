import { archiveDigest, verifyArchive } from "./archive.mjs";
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
import { settings, deployOptions } from "./settings.mjs";
const [command, name, ...args] = process.argv.slice(2);
const readJSON = (path) => JSON.parse(readFileSync(path, "utf8"));
const save = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const root = resolve(".moonfall", name || "");
const latest = root + "/latest.json";
const run = (cli, args, opts = {}) =>
  execFileSync(cli, args, { stdio: "inherit", ...opts });
async function load() {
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
  await verifyArchive(dir);
  return plan;
}
async function snapshot(operator) {
  const { assets } = planFor(name, operator);
  console.log("Building guest with immutable settings", assets);
  const path = "infrastructure/tokens/deployment.json";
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
      "cartesi/rollups-runtime:0.12.0-beta.1@sha256:8f2572418b4aa0a1bf32f2833faa5892536df9c1c36a8af87071afa36908be54",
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
  writeFileSync(location + "/SHA256SUMS", await archiveDigest(archive));
  save(location + "/manifest.json", plan);
  save(latest + ".tmp", plan);
  renameSync(latest + ".tmp", latest);
  console.log("Validator snapshot", archive);
  return plan;
}
async function site(plan, app, url, config) {
  if (!isAddress(app || "") || !url)
    throw Error("Usage: ./start site NETWORK APP HTTPS_NODE");
  if (!config.chat)
    throw Error(
      "Set " +
        name.toUpperCase() +
        "_CHAT_URL to the public WSS waiting room relay",
    );
  const chain = chainFor(plan);
  const endpoint = config.rpc || chain.rpcUrls.default.http[0];
  for (const [raw, protocol] of [
    [url, "https:"],
    [endpoint, "https:"],
    ...(config.chat ? [[config.chat, "wss:"]] : []),
  ]) {
    if (!URL.canParse(raw)) throw Error("Invalid public endpoint");
    const u = new URL(raw);
    if (
      u.protocol !== protocol ||
      u.username ||
      u.password ||
      u.hash ||
      (raw === url && u.search)
    )
      throw Error(
        "Use public HTTPS endpoints and optional WSS chat without credentials",
      );
  }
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
  run("npm", ["run", "build", "--", "--outDir", outDir, "--emptyOutDir"], {
    env: {
      ...process.env,
      VITE_CHAIN_ID: String(chain.id),
      VITE_APP: app,
      VITE_NODE_URL: base,
      VITE_RPC_URL: endpoint,
      VITE_OPERATOR: plan.assets.operator,
      VITE_CHAT_URL: config.chat || "",
    },
  });
  save(outDir + "/deployment.json", { ...plan, ...result });
  console.log("Serve only this directory over HTTPS:", outDir);
}
async function main() {
  const profile = settings(name);
  if (command === "site") {
    if (args.length > 2)
      throw Error("Usage: ./start site NETWORK [APP HTTPS_NODE]");
    return site(
      await load(),
      args[0] ?? profile.app,
      args[1] ?? profile.node,
      profile,
    );
  }
  if (command !== "deploy") throw Error("Choose deploy or site");
  const options = deployOptions(name, profile, args);
  const plan = options.resume ? await load() : await snapshot(options.operator);
  console.log(plan);
  const config = {
    root: resolve("infrastructure/deployment"),
    configFile: false,
    envFile: false,
    publicDir: false,
    define: { __MOONFALL_PLAN__: JSON.stringify(plan) },
    build: { outDir: root + "/wallet", emptyOutDir: true },
    preview: { host: "127.0.0.1", port: 5175, strictPort: true },
  };
  await build(config);
  if (!options.buildOnly) {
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
