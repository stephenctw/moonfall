// Load the same TS modules and viem encoders as the wallet UI, without a chain.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import {
  parseAbi,
  encodeFunctionData,
  encodeEventTopics,
  encodeAbiParameters,
  sha256,
  stringToHex,
} from "viem";
import { fileURLToPath } from "node:url";

const app = "0x" + "1".repeat(40),
  who = "0x" + "2".repeat(40);
const tx = {
  hash: "0x" + "a".repeat(64),
  who,
  label: "Vote",
  stage: "Submitted",
};
const asHex = (value) => stringToHex(JSON.stringify(value));
let server, wallet, rpc, safety, network, inputBox, readArchive;

before(async () => {
  for (const key of Object.keys(process.env))
    if (key.startsWith("VITE_")) delete process.env[key];
  process.env.VITE_APP = app;
  globalThis.location = { port: "5174" };
  globalThis.window = new EventTarget();
  server = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    configFile: false,
    envFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  network = await server.ssrLoadModule("/infrastructure/cartesi/network.ts");
  ({ rpc } = await server.ssrLoadModule("/infrastructure/wallet/client.ts"));
  wallet = await server.ssrLoadModule("/infrastructure/wallet/transactions.ts");
  safety = await server.ssrLoadModule("/infrastructure/cartesi/safety.ts");
  ({ inputBox } = await server.ssrLoadModule(
    "/infrastructure/deployment/deployment.ts",
  ));
  ({ readArchive } = await server.ssrLoadModule(
    "/infrastructure/cartesi/archive.ts",
  ));
});
after(async () => await server?.close());
beforeEach(() => {
  globalThis.localStorage = Object.create({
    getItem(key) {
      return this[key] ?? null;
    },
    setItem(key, value) {
      this[key] = String(value);
    },
    removeItem(key) {
      delete this[key];
    },
  });
});

function log(address = inputBox, appContract = app) {
  return {
    address,
    topics: encodeEventTopics({
      abi: parseAbi([
        "event InputAdded(address indexed appContract,uint256 indexed index,bytes input)",
      ]),
      eventName: "InputAdded",
      args: { appContract, index: 15n },
    }),
    data: encodeAbiParameters([{ type: "bytes" }], ["0x1234"]),
  };
}
test("receipt logs must come from this InputBox and target this app", () => {
  for (const [i, logs] of [
    [],
    [log(who)],
    [log(inputBox, who)],
    [log(who), log(inputBox, who), log()],
  ].entries()) {
    wallet.mined(
      { ...tx, hash: String(i) },
      { status: "success", blockNumber: 99n, logs },
    );
    const [entry] = wallet.entries();
    assert.equal(
      entry.stage,
      i === 3 ? "Mined · waiting for game" : "Confirmed",
    );
    assert.equal(entry.index, i === 3 ? "15" : undefined);
  }
  wallet.mined(tx, { status: "reverted", blockNumber: 100n, logs: [] });
  assert.equal(wallet.entries()[0].stage, "Reverted");
});

for (const status of [
  "ACCEPTED",
  "REJECTED",
  "EXCEPTION",
  "MACHINE_HALTED",
  "CYCLE_LIMIT_EXCEEDED",
  "PENDING",
]) {
  test("Cartesi input status " + status, async (t) => {
    wallet.mined(tx, { status: "success", blockNumber: 12n, logs: [log()] });
    const [pending] = wallet.entries();
    const data = { status, transaction_hash: tx.hash, index: "0xf" };
    t.mock.method(globalThis, "fetch", async (_, options) => {
      const req = JSON.parse(options.body);
      assert.equal(req.method, "cartesi_getInput");
      assert.deepEqual(req.params, { application: app, input_index: "0xf" });
      return Response.json({ result: { data } });
    });
    await wallet.sync(pending);
    const [updated] = wallet.entries();
    assert.equal(
      updated.stage,
      status === "ACCEPTED"
        ? "Accepted"
        : status === "PENDING"
          ? pending.stage
          : "Rejected",
    );
    if (status === "ACCEPTED") {
      let finalized = false;
      t.mock.method(rpc, "readContract", async (call) => {
        if (call.functionName === "getOutputsMerkleRootValidator") return who;
        assert.equal(call.functionName, "wasInputFinalized");
        assert.deepEqual(call.args, [app, 15n, 12n]);
        return finalized;
      });
      await wallet.sync(updated);
      assert.equal(wallet.entries()[0].stage, "Accepted");
      finalized = true;
      await wallet.sync(updated);
      assert.equal(wallet.entries()[0].stage, "Finalized");
    }
    if (status !== "PENDING") {
      assert.equal(wallet.pendingTx(wallet.entries()[0]), false);
      wallet.record(pending);
      assert.equal(wallet.pendingTx(wallet.entries()[0]), false);
    }
  });
}

test("unrelated transaction hashes and indexes cannot mark a vote accepted", async (t) => {
  wallet.mined(tx, { status: "success", blockNumber: 22n, logs: [log()] });
  const [pending] = wallet.entries();
  const data = { transaction_hash: who, index: "0xf", status: "ACCEPTED" };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ result: { data } }),
  );
  await wallet.sync(pending);
  assert.deepEqual(wallet.entries(), [pending]);
  Object.assign(data, { transaction_hash: tx.hash, index: "0xe" });
  await wallet.sync(pending);
  assert.deepEqual(wallet.entries(), [pending]);
});

test("wallet history survives malformed storage and keeps only 40 recent transactions", () => {
  for (const text of ["{", "null", "{}", "[null]", '[{"stage":"Accepted"}]']) {
    localStorage.setItem("moonfall-tx/" + app, text);
    assert.deepEqual(wallet.entries(), []);
  }
  localStorage.setItem("moonfall-tx/" + app, JSON.stringify([null, tx, 42]));
  assert.deepEqual(wallet.entries(), [tx]);
  for (let i = 0; i < 50; i++) wallet.record({ ...tx, hash: String(i) });
  assert.equal(wallet.entries().length, 40);
  assert.equal(wallet.entries().at(-1).hash, "10");
});

test("archive authenticates notice, replay bytes, room, phase and updated challenges", async (t) => {
  const replay = JSON.stringify({
    id: "one",
    phase: "closed",
    sessions: { player: who },
  });
  const receipt = {
    id: "one",
    digest: sha256(stringToHex(replay)).slice(2),
    output: 7,
    challenges: [],
  };
  const data = {
    index: "0x7",
    decoded_data: { type: "Notice", payload: asHex({ replay }) },
  };
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ result: { data } }),
  );
  const read = (r = receipt, cached) =>
    readArchive("https://node.test", app, r, cached);
  const game = await read();
  assert.deepEqual(game.sessions, {});
  assert.deepEqual(
    (await read({ ...receipt, challenges: [who] }, game)).challenges,
    [who],
  );
  assert.equal(fetch.mock.callCount(), 1);
  await assert.rejects(
    read(receipt, { ...game, replay: replay + " " }),
    /does not match/,
  );
  await assert.rejects(
    read({ ...receipt, id: "two" }),
    /Unexpected settlement/,
  );
  const open = JSON.stringify({ id: "one", phase: "night" });
  await assert.rejects(
    read(
      { ...receipt, digest: sha256(stringToHex(open)).slice(2) },
      { ...game, replay: open },
    ),
    /Unexpected settlement/,
  );
  data.index = "0x8";
  await assert.rejects(read(), /Waiting/);
  data.index = "0x7";
  data.decoded_data.type = "Voucher";
  await assert.rejects(read(), /Waiting/);
});

test("room cleanup needs a finalized settlement proof twice, at least a day apart", async (t) => {
  let now = 1700000000000,
    valid = true;
  t.mock.method(Date, "now", () => now);
  const secret = "moonfall/" + app + "/one/" + who + "/key";
  const other = secret.replace("/one/", "/two/");
  localStorage.setItem(secret, "keep");
  localStorage.setItem(other, "keep");
  const notice = {
    game: "one",
    result: { credited: true },
    replay: JSON.stringify({ id: "one" }),
  };
  const data = { index: "0x7", output_hashes_siblings: [] };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/rpc"))
      return Response.json({
        result: {
          data: {
            ...data,
            raw_data: encodeFunctionData({
              abi: parseAbi(["function Notice(bytes)"]),
              functionName: "Notice",
              args: [asHex(notice)],
            }),
          },
        },
      });
    return Response.json({
      reports: [{ payload: asHex({ settled: true, output: 7 }) }],
    });
  });
  t.mock.method(rpc, "getChainId", async () => 31337);
  t.mock.method(rpc, "getBlock", async (opts) => {
    assert.equal(opts.blockTag, "finalized");
    return { number: 30n };
  });
  t.mock.method(rpc, "getCode", async () => "0x12");
  const verify = t.mock.method(rpc, "readContract", async (call) => {
    assert.equal(call.functionName, "validateOutput");
    assert.equal(call.blockNumber, 30n);
    assert.equal(call.args[1][0], 7n);
    if (!valid) throw Error("unfinalized");
  });
  const check = () => safety.retainUntilFinal("one");
  await check();
  data.output_hashes_siblings = [tx.hash];
  notice.game = "two";
  now += 86400000;
  await check();
  assert.equal(verify.mock.callCount(), 0);
  notice.game = "one";
  now += 86400000;
  await check();
  now += 86340000;
  await check();
  assert.equal(localStorage.getItem(secret), "keep");
  valid = false;
  now += 60000;
  await assert.rejects(check(), /unfinalized/);
  assert.equal(localStorage.getItem(secret), "keep");
  valid = true;
  now += 60000;
  await check();
  assert.equal(localStorage.getItem(secret), null);
  assert.equal(localStorage.getItem(other), "keep");
});

test("node checks reject disabled, mismatched, stalled and lagging applications", async (t) => {
  const info = {
    iapplication_address: app,
    status: "OK",
    enabled: true,
    last_input_check_block: "0x46",
  };
  let data = info;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ result: { data } }),
  );
  t.mock.method(rpc, "getBlock", async () => ({ number: 100n }));
  assert.equal(await safety.checkNode(), 30);
  for (const bad of [
    { enabled: false },
    { status: "FAILED" },
    { iapplication_address: who },
    { last_input_check_block: "0x45" },
  ]) {
    data = { ...info, ...bad };
    await assert.rejects(safety.checkNode(), /unavailable|behind/);
  }
});

test("Dave status follows epoch boundaries, disputes, staging and acceptance", async (t) => {
  const epoch = [3n, 10n, 20n, who, false, 100n];
  const results = {
    getOutputsMerkleRootValidator: app,
    getCurrentSealedEpoch: epoch,
    getMatchCreatedCount: 0n,
    getClaimStagingPeriod: 20n,
    wasInputFinalized: false,
  };
  t.mock.method(rpc, "readContract", async (call) => {
    assert.ok(Object.hasOwn(results, call.functionName));
    if (call.functionName === "getMatchCreatedCount")
      assert.equal(call.address, who);
    return results[call.functionName];
  });
  let height = 105n;
  t.mock.method(rpc, "getBlockNumber", async () => height);
  assert.equal(await network.finality(9n), "");
  assert.match(await network.finality(9n, 50n), /output proof/);
  assert.match(await network.finality(20n), /epoch to seal/);
  assert.match(await network.finality(10n), /Tournament open/);
  results.getMatchCreatedCount = 1n;
  assert.match(await network.finality(19n), /PRT dispute/);
  epoch[4] = true;
  assert.match(await network.finality(14n), /15 blocks remaining/);
  height = 120n;
  assert.match(await network.finality(14n), /epoch acceptance/);
  results.wasInputFinalized = true;
  assert.equal(await network.finality(14n, 50n), "Finalized by Dave");
});

test("wallet inspection refuses a lobby from another chain, token or Portal", async (t) => {
  const { token, portal } = await server.ssrLoadModule(
    "/infrastructure/deployment/deployment.ts",
  );
  const expected = { chain: 31337, token: token.toLowerCase(), portal };
  let assets = expected;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ reports: [{ payload: asHex({ assets }) }] }),
  );
  t.mock.method(rpc, "getBlock", async () => ({ timestamp: 77n }));
  assert.equal((await network.inspect()).now, 77);
  for (const mismatch of [{ chain: 1 }, { token: who }, { portal: who }]) {
    assets = { ...expected, ...mismatch };
    await assert.rejects(network.inspect(), /mismatch/);
  }
});

test("registration respects the manual gas floor and rounds up the live quote with margin", async () => {
  const { estimateGasReserve } = await server.ssrLoadModule(
    "/infrastructure/wallet/useRegistration.ts",
  );
  assert.deepEqual(estimateGasReserve(1, 0.1, 125000), {
    budget: 1,
    reserve: 300,
  });
  assert.deepEqual(estimateGasReserve(1, 2, 125000), {
    budget: 3,
    reserve: 900,
  });
  assert.equal(estimateGasReserve(0.333, 0, 125000).reserve, 100);
});

test("Pack dawn reports stay seat-specific and match the night orders", async () => {
  const crypto = await server.ssrLoadModule("/application/frontend/crypto.ts");
  const g = {
    id: "new-moon",
    moderator: who,
    round: 1,
    capacity: 9,
    keys: {},
    moves: {},
  };
  const actors = [
    who,
    ...Array.from(
      { length: 8 },
      (_, i) => "0x" + String(i + 10).padStart(40, "0"),
    ),
  ];
  const clear = crypto.temporaryKeys(g.id);
  try {
    for (const p of actors) g.keys[p] = (await crypto.register(g.id, p)).key;
    g.alive = crypto.seats(g);
    g.roles = await crypto.deal(g);
    const roles = await Promise.all(g.alive.map((p) => crypto.role(g, p)));
    assert.equal([...roles].sort().join(""), "CHSVVVWW");
    const seat = (r) => g.alive[roles.indexOf(r)];
    for (const [i, p] of g.alive.entries()) {
      const order = { V: "-", W: "H", H: "W", C: "V", S: "W" }[roles[i]];
      g.moves[p] = await crypto.move(
        g,
        p,
        order === "-" ? "-" : String(roles.indexOf(order)),
      );
    }
    const { fallen, visions } = await crypto.resolvePack(g);
    assert.deepEqual(fallen, [seat("H"), seat("W")]);
    assert.ok(Object.values(visions).every((box) => box.length === 58));
    g.visions = visions;
    assert.deepEqual(await crypto.vision(g, seat("S")), {
      target: seat("W"),
      answer: "W",
    });
    assert.equal((await crypto.vision(g, seat("C"))).answer, "-");
    g.visions[seat("S")] = g.visions[seat("C")];
    assert.equal((await crypto.vision(g, seat("S"))).answer, "?");
    assert.deepEqual(Object.keys(localStorage), []);
  } finally {
    clear();
  }
});

test("wallet match history deduplicates results and stores no game secrets", async () => {
  const { remember } = await server.ssrLoadModule(
    "/application/frontend/History.tsx",
  );
  const g = {
    id: "oaks",
    history: [{ time: 10 }],
    stake: 2500,
    keys: { [who]: "seat" },
    result: {
      status: "verified",
      roles: { [who]: "V" },
      winner: "village",
      payouts: { [who]: 2900 },
      evidence: "private",
    },
  };
  remember(g, who);
  remember(g, who);
  remember(g, app);
  assert.equal(Object.keys(localStorage).length, 1);
  assert.deepEqual(JSON.parse(Object.values(localStorage)[0]), [
    { id: g.id, result: "Win", net: 400, time: 10 },
  ]);
});
