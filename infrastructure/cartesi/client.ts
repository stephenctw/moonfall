import { hexToString, toHex } from "viem";

export class NodeError extends Error {
  readonly code: "NODE_UNAVAILABLE" | "INVALID_REPORT" | "STALE_NODE";
  constructor(code: NodeError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

// Transport only. Consumers still verify receipts, notice digests and voucher proofs.
export function createCartesiClient(
  base: string,
  application: string,
  request = fetch,
) {
  async function post(
    path: string,
    body: string,
    type: string,
    signal?: AbortSignal,
  ) {
    const timeout = AbortSignal.timeout(10000);
    const result = await request(base + path, {
      method: "POST",
      headers: { "Content-Type": type },
      body,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!result.ok)
      throw new NodeError("NODE_UNAVAILABLE", "Waiting for the Cartesi node");
    return result.json();
  }
  async function rpc(method: string, params: object, signal?: AbortSignal) {
    const reply = await post(
      "/rpc",
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: { application, ...params },
      }),
      "application/json",
      signal,
    );
    if (reply.error)
      throw new NodeError("NODE_UNAVAILABLE", reply.error.message);
    return reply.result?.data;
  }
  return {
    async inspect(body: string, signal?: AbortSignal) {
      const { reports } = await post(
        "/inspect/" + application,
        body,
        "application/octet-stream",
        signal,
      );
      if (!reports?.[0]?.payload)
        throw new NodeError("INVALID_REPORT", "Waiting for the Cartesi node");
      const data = JSON.parse(hexToString(reports[0].payload));
      if (data?.error)
        throw new NodeError("INVALID_REPORT", String(data.error));
      return data;
    },
    getApplication: () => rpc("cartesi_getApplication", {}),
    getInput: (index: bigint | number, signal?: AbortSignal) =>
      rpc("cartesi_getInput", { input_index: toHex(index) }, signal),
    getOutput: (index: bigint | number) =>
      rpc("cartesi_getOutput", { output_index: toHex(index) }),
  };
}

export async function checkHealth({
  app,
  base,
  remote,
  block,
  request = fetch,
}: {
  app: string;
  base: string;
  remote: boolean;
  block: { number: bigint; timestamp: bigint };
  request?: typeof fetch;
}) {
  const info = await createCartesiClient(base, app, request).getApplication();
  if (
    info?.iapplication_address?.toLowerCase() !== app.toLowerCase() ||
    info.status !== "OK" ||
    !info.enabled ||
    info.last_input_check_block == null
  )
    throw new NodeError("NODE_UNAVAILABLE", "Game node unavailable");
  const lag = Number(block.number - BigInt(info.last_input_check_block));
  if (remote && Math.abs(Date.now() / 1000 - Number(block.timestamp)) > 90)
    throw new NodeError(
      "STALE_NODE",
      "Stale Ethereum block or incorrect device clock",
    );
  if (!Number.isSafeInteger(lag) || lag > (remote ? 3 : 30))
    throw new NodeError("STALE_NODE", "Game node is " + lag + " blocks behind");
  return Math.max(0, lag);
}
