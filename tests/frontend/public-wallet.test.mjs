import { createServer } from "vite";
import test from "node:test";
import assert from "node:assert/strict";

test("public signing stays scoped to one game and retries follow receipt state", async (t) => {
  const app = "0x" + "1".repeat(40);
  const server = await createServer({
    configFile: false,
    envFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "test-network",
        configResolved(config) {
          Object.assign(config.env, {
            VITE_CHAIN_ID: "11155111",
            VITE_APP: app,
            VITE_NODE_URL: "https://example.invalid/node",
            VITE_RPC_URL: "https://example.invalid/rpc",
            VITE_CHAT_URL: "wss://example.invalid/chat",
          });
        },
      },
    ],
  });
  t.after(() => server.close());
  const saved = new Map();
  globalThis.window = new EventTarget();
  const owner = "0x" + "3".repeat(40);
  window.ethereum = {
    request: async ({ method }) => {
      if (method === "eth_accounts") return [owner];
      if (method === "eth_chainId") return "0xaa36a7";
      throw Error("Unexpected wallet submission");
    },
  };
  globalThis.localStorage = {
    getItem: (k) => saved.get(k),
    setItem: (k, v) => saved.set(k, v),
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.localStorage;
  });
  const load = (path) =>
    server.ssrLoadModule("/infrastructure/" + path + ".ts");
  const { remote, chain } = await load("deployment/deployment");
  assert.ok(remote);
  assert.equal(chain.id, 11155111);
  const s = await load("sessions/signers");
  const signer = { address: "0x" + "2".repeat(40) };
  const g = { id: "a", sessions: { alice: signer.address } };
  s.preparePublic("a", "alice", signer);
  await assert.rejects(s.freshSigner("b", "alice"));
  await assert.rejects(s.freshSigner("a", "bob"));
  assert.equal(await s.freshSigner("a", "alice"), signer);
  await assert.rejects(s.freshSigner("a", "alice"));
  s.rememberSigner("a", "alice", signer);
  assert.equal(s.sessionFor(g, "alice"), signer);
  assert.equal(s.sessionFor({ ...g, sessions: {} }, "alice"), undefined);
  assert.equal(s.sessionFor({ ...g, id: "b" }, "alice"), undefined);
  s.revokeSigner("a", "alice");
  assert.equal(s.sessionFor(g, "alice"), undefined);
  s.preparePublic("a", "alice", signer);
  s.discardPrepared("a", "alice");
  await assert.rejects(s.freshSigner("a", "alice"));
  const { rpc } = await load("wallet/client");
  t.mock.method(rpc, "getChainId", async () => chain.id);
  t.mock.method(rpc, "getBalance", async () => 1n);
  t.mock.method(rpc, "getGasPrice", async () => 10n);
  t.mock.method(rpc, "estimateContractGas", async () => 90000n);
  const { send } = await load("cartesi/network");
  const active = { id: "round", sessions: { [owner]: signer.address } };
  s.keepGasSeat("round", owner, signer);
  s.rememberSigner("round", owner, signer);
  assert.equal(s.refundable(owner).length, 0);
  await assert.rejects(
    send(owner, { game: "round", action: "vote", turn: 7 }, active),
    /Session gas unavailable/,
  );
  assert.equal(s.sessionFor(active, owner), undefined);
  assert.equal(s.refundable(owner).length, 1);
  assert.equal(s.refundable("bob").length, 0);
  s.forgetGas(signer.address);
  assert.equal(s.refundable(owner).length, 0);
  const { record, inFlight } = await load("wallet/transactions");
  const tx = { hash: "0x1234", who: "alice", label: "vote · a", turn: 3 };
  for (const [stage, blocked] of [
    ["Submitted", true],
    ["Mined · waiting for game", true],
    ["Rejected", false],
    ["Submitted", false],
  ]) {
    record({ ...tx, stage });
    assert.equal(inFlight("alice", tx.label, 3), blocked);
    assert.ok(!inFlight("bob", tx.label, 3));
    assert.ok(!inFlight("alice", tx.label, 4));
  }
});
