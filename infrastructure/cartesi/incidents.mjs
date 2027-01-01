import { statSync } from "node:fs";

// A separate validator supervisor touches the file only on a successful probe.
export function checkHeartbeat(path, now = Date.now()) {
  const file = statSync(path);
  const age = now - file.mtimeMs;
  if (!file.isFile() || age < -5000 || age > 180000)
    throw Error("Validator heartbeat unavailable");
}

// Only allowlisted incident codes leave the process. Provider errors can contain RPC credentials.
export function incidents({
  app,
  chain,
  endpoint,
  send = fetch,
  log = console.log,
}) {
  if (endpoint) {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.hash)
      throw Error(
        "Use an HTTPS monitoring webhook without user credentials or fragment",
      );
  }
  let active = null;
  return async function report(code) {
    if (active === code) return;
    const message = {
      service: "moonfall",
      chain,
      app,
      status: code ? "alert" : "recovered",
      issue: code ?? active,
      at: new Date().toISOString(),
    };
    log(JSON.stringify(message));
    if (endpoint) {
      try {
        const result = await send(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(message),
          signal: AbortSignal.timeout(5000),
          redirect: "error",
        });
        if (!result.ok) throw Error();
      } catch {
        log(
          "Monitor notification failed. Check receiver configuration and availability.",
        );
        return;
      }
    }
    active = code;
  };
}

export async function checkHealth({
  app,
  block,
  base,
  remote,
  request = fetch,
}) {
  const response = await request(base + "/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "cartesi_getApplication",
      params: { application: app },
    }),
  });
  if (!response.ok) throw Error("Node status unavailable");
  const info = (await response.json()).result?.data;
  if (
    info?.iapplication_address?.toLowerCase() !== app.toLowerCase() ||
    info.status !== "OK" ||
    !info.enabled ||
    info.last_input_check_block == null
  )
    throw Error("Node unhealthy");
  const lag = block.number - BigInt(info.last_input_check_block);
  if (remote && Math.abs(Date.now() / 1000 - Number(block.timestamp)) > 90)
    throw Error("Stale RPC head");
  if (lag > (remote ? 3n : 30n)) throw Error("Input scan lag");
  return Number(lag < 0n ? 0n : lag);
}
