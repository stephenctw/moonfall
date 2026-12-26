import assert from "node:assert/strict";
import { hexToString } from "viem";

export async function checkGuest(rpc, nodeUrl, app, assets) {
  const base = nodeUrl.replace(/\/+$/, "");
  async function post(path, body, type) {
    const response = await fetch(base + path, {
      method: "POST",
      body,
      headers: { "Content-Type": type },
      signal: AbortSignal.timeout(15000),
    });
    assert.ok(response.ok, "Node request failed " + response.status);
    return response.json();
  }
  const node = (
    await post(
      "/rpc",
      JSON.stringify({
        id: 1,
        jsonrpc: "2.0",
        method: "cartesi_getApplication",
        params: { application: app },
      }),
      "application/json",
    )
  ).result?.data;
  assert.equal(node?.iapplication_address?.toLowerCase(), app.toLowerCase());
  assert.ok(node.enabled && node.status === "OK");
  const lag =
    (await rpc.getBlockNumber()) - BigInt(node.last_input_check_block);
  assert.ok(lag <= 3n && lag >= -3n, "Input scan is out of sync");
  const inspect = async (query) =>
    JSON.parse(
      hexToString(
        (await post("/inspect/" + app, query, "application/octet-stream"))
          .reports[0].payload,
      ),
    );
  const lobby = await inspect("?{}");
  assert.deepEqual(lobby.assets, assets);
  assert.ok(Array.isArray(lobby.games) && lobby.games.length <= 20);
  assert.equal((await inspect("@accounting")).difference, "0");
  return lag;
}
