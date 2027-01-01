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

export { checkHealth } from "./client.ts";
