import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  settings,
  deployOptions,
} from "../../infrastructure/deployment/settings.mjs";
import { planFor } from "../../infrastructure/deployment/protocol.mjs";

const testAccount = "0x" + "a".repeat(40);
const mainAccount = "0x" + "b".repeat(40);

test("root .env supplies only the selected network's public fields", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "moonfall-settings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, ".env");
  assert.equal(settings("testnet", {}, path).operator, "");
  writeFileSync(
    path,
    `TESTNET_OPERATOR="${testAccount}"
TESTNET_APP=${mainAccount}
TESTNET_NODE_URL=https://node.example
TESTNET_RPC_URL=https://rpc.example
TESTNET_CHAT_URL=wss://chat.example
MAINNET_OPERATOR=${mainAccount}
VITE_RPC_URL=ignored
TESTNET_PRIVATE_KEY=ignored
MOONFALL_TEST_SENTINEL=ignored
`,
  );
  assert.deepEqual(settings("testnet", {}, path), {
    operator: testAccount,
    app: mainAccount,
    node: "https://node.example",
    rpc: "https://rpc.example",
    chat: "wss://chat.example",
  });
  assert.deepEqual(settings("mainnet", {}, path), {
    operator: mainAccount,
    app: "",
    node: "",
    rpc: "",
    chat: "",
  });
  assert.equal(process.env.MOONFALL_TEST_SENTINEL, undefined);
  assert.throws(() => settings("devnet", {}, path), /Choose/);
  const overrides = settings(
    "testnet",
    { TESTNET_OPERATOR: mainAccount, VITE_RPC_URL: "https://override.example" },
    path,
  );
  assert.equal(overrides.operator, mainAccount);
  assert.equal(overrides.rpc, "https://override.example");
  assert.equal(
    deployOptions("testnet", overrides, [testAccount]).operator,
    testAccount,
  );
});

test("build-only never opens a wallet and resume uses the saved plan", () => {
  const config = { operator: testAccount };
  assert.deepEqual(deployOptions("testnet", config, ["--build-only"]), {
    operator: testAccount,
    buildOnly: true,
  });
  assert.deepEqual(
    deployOptions("testnet", config, [mainAccount, "--build-only"]),
    { operator: mainAccount, buildOnly: true },
  );
  assert.deepEqual(deployOptions("testnet", config, ["--resume"]), {
    resume: true,
    buildOnly: false,
  });
  assert.throws(() => deployOptions("mainnet", {}, []), /MAINNET_OPERATOR/);
  assert.throws(() => deployOptions("testnet", config, ["--other"]), /Usage/);
  assert.throws(
    () => deployOptions("testnet", config, ["--build-only", testAccount]),
    /Usage/,
  );
  assert.throws(
    () => planFor("testnet", "0x" + "1".repeat(64)),
    /public operator/,
  );
});
