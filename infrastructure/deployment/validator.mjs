import { execFileSync } from "node:child_process";
import { realpathSync, accessSync, constants } from "node:fs";
import { isAddress } from "viem";

export function validatorEnv(plan, env = process.env) {
  const required = [
    "CARTESI_DATABASE_CONNECTION",
    "CARTESI_BLOCKCHAIN_HTTP_ENDPOINT",
    "CARTESI_AUTH_PRIVATE_KEY_FILE",
    "CARTESI_PRT_AUTH_PRIVATE_KEY_FILE",
  ];
  for (const field of required)
    if (!env[field]) throw Error("Missing " + field);
  const files = required.slice(2).map((field) => {
    try {
      accessSync(env[field], constants.R_OK);
      return realpathSync(env[field]);
    } catch {
      throw Error("Cannot read " + field);
    }
  });
  if (files[0] === files[1])
    throw Error("Use separate claimer and PRT signer files");
  const pinned = {
    CARTESI_BLOCKCHAIN_ID: String(plan.assets.chain),
    CARTESI_CONTRACTS_INPUT_BOX_ADDRESS: plan.inputBox,
    CARTESI_CONTRACTS_DAVE_APP_FACTORY_ADDRESS: plan.factory,
    CARTESI_AUTH_KIND: "private_key_file",
    CARTESI_PRT_AUTH_KIND: "private_key_file",
    CARTESI_FEATURE_MACHINE_HASH_CHECK_ENABLED: "true",
    CARTESI_FEATURE_CLAIM_SUBMISSION_ENABLED: "true",
  };
  for (const [key, value] of Object.entries(pinned))
    if (env[key] && env[key].toLowerCase() !== value)
      throw Error("Conflicting " + key);
  // The native node binds its HTTP and telemetry services on all interfaces by default.
  const local = {
    CARTESI_JSONRPC_API_ADDRESS: "127.0.0.1:10011",
    CARTESI_INSPECT_ADDRESS: "127.0.0.1:10012",
  };
  for (const [role, port] of Object.entries({
    NODE: 10000,
    ADVANCER: 10002,
    CLAIMER: 10003,
    EVM_READER: 10004,
    JSONRPC: 10005,
    PRT: 10006,
    VALIDATOR: 10007,
  }))
    local["CARTESI_" + role + "_TELEMETRY_ADDRESS"] = "127.0.0.1:" + port;
  return { ...local, ...env, ...pinned };
}

export function matchingRegistration(rows, plan, { app, consensus }) {
  if (!Array.isArray(rows)) throw Error("Unexpected app list");
  if (!rows.length) return false;
  const [row] = rows;
  if (
    rows.length !== 1 ||
    row.name !== "moonfall" ||
    !row.enabled ||
    row.consensus_type !== "PRT" ||
    row.iapplication_address?.toLowerCase() !== app.toLowerCase() ||
    row.iconsensus_address?.toLowerCase() !== consensus.toLowerCase() ||
    row.iinputbox_address?.toLowerCase() !== plan.inputBox ||
    row.template_hash?.toLowerCase() !== plan.hash
  )
    throw Error(
      "Existing registration conflict. Use a dedicated Moonfall database.",
    );
  return true;
}

export function register(
  plan,
  result,
  image,
  env,
  cli = (...args) => {
    try {
      return execFileSync("cartesi-rollups-cli", args, {
        encoding: "utf8",
        env,
        stdio: "pipe",
        timeout: 180000,
      });
    } catch {
      throw Error(
        "Cartesi " +
          args.slice(0, 2).join(" ") +
          " failed. Check CLI version, database, RPC and node configuration.",
      );
    }
  },
) {
  if (!result.exists || !isAddress(result.app))
    throw Error("Application is not deployed");
  cli("db", "init");
  cli("db", "check-version");
  const registered = () =>
    matchingRegistration(JSON.parse(cli("app", "list")), plan, result);
  if (!registered()) {
    cli(
      "app",
      "register",
      "--prt",
      "-n",
      "moonfall",
      "-a",
      result.app,
      "-t",
      image,
    );
    if (!registered()) throw Error("Registration could not be verified");
  }
}
