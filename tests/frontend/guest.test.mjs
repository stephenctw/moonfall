import test from "node:test";
import assert from "node:assert/strict";
import { stringToHex } from "viem";
import { checkGuest } from "./guest.mjs";

const app = "0x" + "a".repeat(40);
const assets = { chain: 11155111, operator: "0x" + "b".repeat(40) };
const rpc = { getBlockNumber: async () => 103n };
const base = "https://node.example";
for (const scenario of [
  "healthy",
  "wrong app",
  "paused",
  "stale",
  "wrong guest",
  "unbalanced",
  "oversized",
  "offline",
]) {
  test("Sepolia guest inspection · " + scenario, async (t) => {
    const node = {
      iapplication_address: scenario === "wrong app" ? assets.operator : app,
      enabled: scenario !== "paused",
      status: "OK",
      last_input_check_block: scenario === "stale" ? 99 : 100,
    };
    t.mock.method(globalThis, "fetch", async (url, opts) => {
      assert.equal(opts.method, "POST");
      if (url === base + "/rpc") {
        const body = JSON.parse(opts.body);
        assert.equal(body.method, "cartesi_getApplication");
        assert.equal(body.params.application, app);
        if (scenario === "offline") return new Response(null, { status: 503 });
        return Response.json({ result: { data: node } });
      }
      assert.equal(url, base + "/inspect/" + app);
      assert.ok(["?{}", "@accounting"].includes(opts.body));
      const report =
        opts.body === "?{}"
          ? {
              assets:
                scenario === "wrong guest" ? { ...assets, chain: 1 } : assets,
              games: scenario === "oversized" ? Array(21).fill({}) : [],
            }
          : { difference: scenario === "unbalanced" ? "1" : "0" };
      return Response.json({
        reports: [{ payload: stringToHex(JSON.stringify(report)) }],
      });
    });
    const result = checkGuest(rpc, base + "/", app, assets);
    if (scenario === "healthy") assert.equal(await result, 3n);
    else await assert.rejects(result, assert.AssertionError);
  });
}
