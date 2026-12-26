// Read-only. No signer, Portal deposits, account access or deployment.
import { createPublicClient, http, isAddress } from "viem";
import { sepolia } from "viem/chains";
import { readFileSync } from "node:fs";
import { checkGuest } from "./guest.mjs";
import { settings } from "../../infrastructure/deployment/settings.mjs";
import {
  checkInfrastructure,
  checkChain,
  planFor,
} from "../../infrastructure/deployment/protocol.mjs";
import networks from "../../infrastructure/tokens/networks.json" with { type: "json" };
import assert from "node:assert/strict";

const config = settings("testnet");
const endpoint = config.rpc || sepolia.rpcUrls.default.http[0];
for (const url of [endpoint, config.node].filter(Boolean)) {
  const u = new URL(url);
  assert.ok(
    u.protocol === "https:" && !u.username && !u.password && !u.hash,
    "Public HTTPS endpoints required",
  );
}
const rpc = createPublicClient({
  chain: sepolia,
  transport: http(endpoint, { timeout: 12000, retryCount: 1 }),
});
const profile = networks.testnet;
if (!config.app && !config.node) {
  await checkInfrastructure(rpc, {
    factory: profile.factory,
    inputBox: networks.inputBox,
    assets: {
      chain: profile.chain,
      token: profile.token,
      portal: networks.portal,
    },
  });
  console.log(
    "Sepolia infrastructure passed at block",
    String(await rpc.getBlockNumber()),
  );
  console.log(
    "SKIP Moonfall application checks. Set TESTNET_APP, TESTNET_OPERATOR and TESTNET_NODE_URL and build the matching testnet image.",
  );
  if (process.argv.includes("--require-app")) process.exitCode = 1;
} else {
  assert.ok(
    isAddress(config.app) && config.node && config.operator,
    "Set TESTNET_APP, TESTNET_NODE_URL and TESTNET_OPERATOR",
  );
  const plan = JSON.parse(
    readFileSync(".moonfall/testnet/latest.json", "utf8"),
  );
  assert.ok(plan.hash);
  assert.deepEqual(plan, planFor("testnet", config.operator, plan.hash));
  const { app, exists, consensus } = await checkChain(rpc, plan);
  assert.ok(
    exists && app.toLowerCase() === config.app.toLowerCase(),
    "Unexpected Sepolia deployment",
  );
  const lag = await checkGuest(rpc, config.node, app, plan.assets);
  console.log(
    "Sepolia deployment, guest, input scan and guest accounting passed",
    { app, consensus, lag },
  );
}
