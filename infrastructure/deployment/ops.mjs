import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createPublicClient, http, isAddress } from "viem";
import { settings, releaseSettings } from "./settings.mjs";
import { checkChain, chainFor } from "./protocol.mjs";
import { install, selectBuild, pinnedPlan, releaseURL } from "./release.mjs";
import { validatorEnv, register } from "./validator.mjs";

const [command, network, ...flags] = process.argv.slice(2);
function doctor() {
  let failures = 0;
  const check = (label, fn) => {
    try {
      if (!fn()) throw Error("missing or unavailable");
      console.log("OK", label);
    } catch (error) {
      failures++;
      console.error("FAIL", label, error.message);
    }
  };
  check("Node 24+", () => Number(process.versions.node.split(".")[0]) >= 24);
  for (const [tool, ...args] of [
    ["python3", "-c", "import sys;assert sys.version_info >= (3,11)"],
    ["curl", "--version"],
    ["tar", "--version"],
    ["flock", "--version"],
    ["docker", "info"],
    ["docker", "buildx", "version"],
    ["docker", "compose", "version"],
  ])
    check(
      [tool, ...(tool === "docker" ? args : [])].join(" "),
      () =>
        spawnSync(tool, args, { timeout: 8000, stdio: "ignore" }).status === 0,
    );
  check(
    "riscv64 binfmt",
    () =>
      process.arch === "riscv64" ||
      ["riscv64", "qemu-riscv64"].some((name) => {
        try {
          return readFileSync(
            "/proc/sys/fs/binfmt_misc/" + name,
            "utf8",
          ).startsWith("enabled");
        } catch {
          return false;
        }
      }),
  );
  if (network) {
    const profile = settings(network),
      release = releaseSettings(network);
    check(
      "release and operator",
      () =>
        releaseURL(network, release) && pinnedPlan(network, profile, release),
    );
    check("application", () => isAddress(profile.app));
    check("validator configuration", () =>
      validatorEnv(pinnedPlan(network, profile, release)),
    );
    for (const tool of ["cartesi-rollups-cli", "cartesi-rollups-node"])
      check(
        tool,
        () =>
          spawnSync(tool, ["--help"], { stdio: "ignore", timeout: 8000 })
            .status === 0,
      );
  }
  if (failures) {
    console.error("See docs/distribution.md for prerequisites.");
    process.exitCode = 1;
  }
}

async function main() {
  if (flags.length || !["fetch", "validator", "doctor"].includes(command))
    throw Error(
      "Use ./start doctor [NETWORK] | fetch NETWORK | validator NETWORK",
    );
  if (command === "doctor") return doctor();
  const profile = settings(network),
    release = releaseSettings(network);
  const plan = pinnedPlan(network, profile, release);
  if (command === "fetch") {
    await install(plan, release);
    selectBuild(plan);
    console.log(
      "Verified",
      plan.hash,
      "for",
      plan.assets.operator,
      "Run ./start deploy",
      network,
      "--resume",
    );
    return;
  }
  if (network === "mainnet" && process.env.MOONFALL_VALIDATE_MAINNET !== "yes")
    throw Error(
      "Set MOONFALL_VALIDATE_MAINNET=yes to allow mainnet validator submissions",
    );
  const env = validatorEnv(plan);
  const node = spawnSync("sh", ["-c", "command -v cartesi-rollups-node"], {
    encoding: "utf8",
  }).stdout.trim();
  if (!node.startsWith("/"))
    throw Error("Install Cartesi Rollups Node 2.0.0-beta.1");
  if (!isAddress(profile.app))
    throw Error("Set the deployed application address");
  const rpc = createPublicClient({
    chain: chainFor(plan),
    transport: http(env.CARTESI_BLOCKCHAIN_HTTP_ENDPOINT),
  });
  let result;
  try {
    result = await checkChain(rpc, plan);
  } catch {
    throw Error("Could not verify RPC, network, token or Dave contracts");
  }
  if (!result.exists || result.app.toLowerCase() !== profile.app.toLowerCase())
    throw Error("Wrong application for this snapshot");
  const image = await install(plan, release);
  register(plan, result, image, env);
  console.log("Starting Cartesi Rollups Node with PRT for", result.app);
  process.execve(node, [node], env);
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
