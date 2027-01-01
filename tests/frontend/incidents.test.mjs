import { statSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { toHex, pad } from "viem";
import assets from "../../infrastructure/tokens/assets.json" with { type: "json" };
import networks from "../../infrastructure/tokens/networks.json" with { type: "json" };
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  incidents,
  checkHealth,
  checkHeartbeat,
} from "../../infrastructure/cartesi/incidents.mjs";
test("validator heartbeat rejects missing, stale, future and directory markers", () => {
  const file = new URL(import.meta.url);
  checkHeartbeat(file, statSync(file).mtimeMs);
  for (const when of [
    statSync(file).mtimeMs + 180001,
    statSync(file).mtimeMs - 6000,
  ])
    assert.throws(() => checkHeartbeat(file, when));
  assert.throws(() => checkHeartbeat(new URL(".", file)));
  assert.throws(() => checkHeartbeat(new URL("missing-heartbeat", file)));
});
test("monitor retries failed notifications, coalesces repeats and reports recovery without secrets", async () => {
  const messages = [],
    logs = [];
  const endpoint = "https://example.invalid/SECRET";
  const report = incidents({
    app: "app",
    chain: 1,
    endpoint,
    log: (m) => logs.push(m),
    send: async (url, options) => {
      assert.equal(url, endpoint);
      assert.equal(options.redirect, "error");
      messages.push(JSON.parse(options.body));
      if (messages.length === 1) throw Error(endpoint);
      return { ok: true };
    },
  });
  for (const code of [
    null,
    "network",
    "network",
    "network",
    "custody_mismatch",
    null,
    null,
  ])
    await report(code);
  assert.deepEqual(
    messages.map((m) => m.status + ":" + m.issue),
    [
      "alert:network",
      "alert:network",
      "alert:custody_mismatch",
      "recovered:custody_mismatch",
    ],
  );
  assert.ok(!JSON.stringify([messages, logs]).includes("SECRET"));
  assert.throws(() => incidents({ endpoint: "http://example.invalid" }));
});
test("monitor checks the selected app, scan lag, health, and head timestamp", async () => {
  let info = {
    enabled: true,
    status: "OK",
    iapplication_address: "app",
    last_input_check_block: "0x61",
  };
  const block = {
    number: 100n,
    timestamp: BigInt(Math.floor(Date.now() / 1000)),
  };
  const run = () =>
    checkHealth({
      app: "app",
      base: "",
      block,
      remote: true,
      request: async () => Response.json({ result: { data: info } }),
    });
  assert.equal(await run(), 3);
  for (const bad of [
    { enabled: false },
    { status: "FAILED" },
    { iapplication_address: "other" },
    { last_input_check_block: "0x60" },
    { last_input_check_block: null },
  ]) {
    const before = info;
    info = { ...before, ...bad };
    await assert.rejects(run());
    info = before;
  }
  block.timestamp -= 120n;
  await assert.rejects(run(), /Stale/);
});

test("the monitor command checks actual RPC responses, exits on a deficit and sends no inputs", async (t) => {
  const app = "0x" + "a".repeat(40);
  const calls = new Set();
  let custody = 10n,
    pending = false;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/inspect/" + app) {
      const view = raw.startsWith("?")
        ? { assets }
        : raw === "@accounting"
          ? {
              available: "10",
              profit: "0",
              locked: "0",
              issued: "0",
              difference: "0",
            }
          : [];
      res.end(
        JSON.stringify({ reports: [{ payload: toHex(JSON.stringify(view)) }] }),
      );
      return;
    }
    const { method, params, id } = JSON.parse(raw);
    calls.add(method);
    const result =
      method === "eth_chainId"
        ? "0x7a69"
        : method === "eth_getBlockByNumber"
          ? { number: "0x2", timestamp: "0x1", transactions: [] }
          : method === "eth_blockNumber"
            ? "0x2"
            : method === "eth_call"
              ? pad(
                  params[0].to.toLowerCase() === app
                    ? networks.inputBox
                    : toHex(pending ? ((pending = false), 9n) : custody),
                )
              : method === "cartesi_getApplication"
                ? {
                    data: {
                      iapplication_address: app,
                      status: "OK",
                      enabled: true,
                      last_input_check_block: "0x2",
                    },
                  }
                : null;
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const run = () =>
    promisify(execFile)(
      process.execPath,
      ["infrastructure/cartesi/keeper.mjs", app, "--monitor", "--once"],
      { env: { VITE_NODE_URL: url, VITE_RPC_URL: url }, timeout: 12000 },
    );
  assert.match((await run()).stdout, /waiting: 0/);
  pending = true;
  const recovered = await run();
  assert.match(recovered.stderr, /Rechecking custody/);
  assert.doesNotMatch(recovered.stdout, /custody_mismatch/);
  custody = 9n;
  await assert.rejects(
    run(),
    (e) => e.code === 1 && e.stdout.includes('"issue":"custody_mismatch"'),
  );
  assert.deepEqual([...calls].sort(), [
    "cartesi_getApplication",
    "eth_blockNumber",
    "eth_call",
    "eth_chainId",
    "eth_getBlockByNumber",
  ]);
});
