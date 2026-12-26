// Opt-in, only after the disposable local dispute test. Restart the node,
// leaving its database, Anvil chain and validators running.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { hexToString } from "viem";
const [, , app, room] = process.argv;
const proof = () =>
  execFileSync(process.execPath, ["tests/frontend/settlement.mjs", app, room], {
    stdio: "inherit",
  });
const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8", timeout: 60000 }).trim();
async function inspect(body) {
  const res = await fetch("http://127.0.0.1:6751/inspect/" + app, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/octet-stream" },
    signal: AbortSignal.timeout(5000),
  });
  assert.ok(res.ok);
  const result = JSON.parse(hexToString((await res.json()).reports[0].payload));
  assert.ok(!result.error);
  return result;
}
function snapshot() {
  return Promise.all([inspect(room), inspect("@accounting"), inspect("?{}")]);
}
proof();
const before = await snapshot();
assert.equal(before[1].difference, "0");
assert.equal(before[2].total, 0, "Cannot restart with active rooms");
const name = "cartesi-werewolf-example-rollups_node-1";
const id = docker("inspect", "--format", "{{.Id}}", name);
assert.match(id, /^[a-f0-9]{64}$/);
assert.equal(
  docker(
    "inspect",
    "--format",
    '{{index .Config.Labels "com.docker.compose.project"}}',
    id,
  ),
  "cartesi-werewolf-example",
);
console.log("Restarting local Rollups Node", name);
docker("restart", id);
let recovered;
for (let i = 0; i < 60; i++) {
  try {
    recovered = await snapshot();
    if (recovered[0].settled) break;
  } catch {
    /* The proxy may answer before inspection is available. */
  }
  await sleep(2000);
}
assert.deepEqual(
  recovered,
  before,
  "Node failed to recover its previous state",
);
proof();
console.log(
  "Restored receipt, accounting, lobby and disputed proof match after restart",
);
