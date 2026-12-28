import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

let server, c, pack;
before(async () => {
  server = await createServer({
    configFile: false,
    envFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  c = await server.ssrLoadModule("/application/frontend/crypto.ts");
  pack = await server.ssrLoadModule("/application/frontend/pack.ts");
});
after(() => server.close());

async function table(t) {
  const actors = Array.from(
    { length: 9 },
    (_, i) => "0x" + String(i + 1).padStart(40, "0"),
  );
  const g = {
    id: crypto.randomUUID(),
    moderator: actors[0],
    round: 1,
    capacity: 9,
    keys: {},
    orders: {},
    visions: {},
    moves: {},
    history: [],
    stage: "hunt",
    hunt_turn: 5,
  };
  t.after(c.temporaryKeys(g.id));
  for (const p of actors) g.keys[p] = (await c.register(g.id, p)).key;
  g.alive = c.seats(g);
  g.roles = await c.deal(g);
  const byRole = {};
  for (const p of g.alive) (byRole[await c.role(g, p)] ??= []).push(p);
  const {
    W: [a, b],
    H: [hunter],
    C: [witch],
    S: [seer],
    V: [v, u, w],
  } = byRole;
  async function resolve(stage, choices) {
    g.stage = stage;
    // Encrypt in seat order but submit in the deliberately chosen order.
    for (const p of g.alive) {
      const raw = choices[p] ?? c.NOOP;
      const code = g.keys[raw] ? String(c.seats(g).indexOf(raw)) : raw;
      g.moves[p] = await c.move(g, p, code);
    }
    if (stage === "hunt")
      for (const actor of Object.keys(choices))
        g.history.push({ turn: g.hunt_turn, action: "move", actor });
    const output = await pack.resolvePack(g);
    const tag = stage + ":" + g.round;
    g.orders[tag] = g.moves;
    g.moves = {};
    if (!Array.isArray(output)) {
      assert.deepEqual(Object.keys(output), g.alive);
      assert.ok(Object.values(output).every((box) => box.length === 58));
      g.visions[tag] = output;
    }
    return output;
  }
  return { g, a, b, witch, hunter, seer, v, u, w, resolve };
}

test("Deal preserves public seat order and limits chat to the pair and round", async (t) => {
  const { g, a, b, seer } = await table(t);
  assert.deepEqual(Object.keys(g.roles), g.alive);
  assert.ok(Object.values(g.roles).every((box) => box.length === 58));
  assert.equal(await c.teammate(g, a), b);
  assert.equal(await c.teammate(g, b), a);
  assert.equal(await c.teammate(g, seer), undefined);
  const box = await c.wolfMessage(g, a, b, "attack");
  assert.equal(await c.wolfMessage(g, b, a, undefined, box), "attack");
  for (const outsider of [seer, g.moderator])
    assert.equal(await c.wolfMessage(g, outsider, a, undefined, box), "?");
  g.round++;
  assert.equal(await c.wolfMessage(g, b, a, undefined, box), "?");
});

for (const reverse of [true, false]) {
  test(
    "First wolf wins independently of the seat list, reversed = " + reverse,
    async (t) => {
      const { g, a, b, hunter, witch, seer, v, resolve } = await table(t);
      const [first, second] = reverse ? [b, a] : [a, b];
      assert.deepEqual((await pack.packChoices(g, a)).options, g.alive);
      await resolve("hunt", { [first]: hunter, [second]: v, [seer]: a });
      g.stage = "potion";
      assert.equal((await pack.packChoices(g, witch)).prey, hunter);
      assert.deepEqual(await pack.vision(g, seer), { target: a, answer: "W" });
      for (const p of g.alive.filter((p) => p !== witch))
        assert.equal((await pack.packChoices(g, p)).label, "Noop");
      await resolve("potion", {});
      g.stage = "shot";
      assert.equal((await pack.packChoices(g, hunter)).label, "Shoot");
      assert.deepEqual(
        await resolve("shot", { [hunter]: a }),
        g.alive.filter((p) => [a, hunter].includes(p)),
      );
      g.visions["hunt:1"][seer] = g.visions["hunt:1"][witch];
      assert.equal((await pack.vision(g, seer)).answer, "?");
    },
  );
}

test("Invalid first order falls through and a Witch cannot heal herself", async (t) => {
  const { g, a, b, seer, v, witch, resolve } = await table(t);
  await resolve("hunt", { [a]: "?", [b]: witch, [seer]: v });
  g.stage = "potion";
  const choice = await pack.packChoices(g, witch);
  assert.equal(choice.prey, witch);
  assert.equal(choice.canHeal, false);
  assert.ok(!choice.options.includes(witch));
  assert.equal((await pack.vision(g, seer)).answer, "V");
  await resolve("potion", { [witch]: "+" });
  assert.deepEqual(await resolve("shot", {}), [witch]);
});

test("Poison cancels a Hunter shot even when wolves attack the same seat", async (t) => {
  const { g, a, b, witch, seer, hunter, v, resolve } = await table(t);
  await resolve("hunt", { [a]: hunter, [b]: v, [seer]: a });
  await resolve("potion", { [witch]: hunter });
  g.stage = "shot";
  assert.equal((await pack.packChoices(g, hunter)).label, "Noop");
  assert.deepEqual(await resolve("shot", { [hunter]: a }), [hunter]);
});

test("Ballot responses only allow the voted Hunter to shoot", async (t) => {
  const { g, a, hunter, v, resolve } = await table(t);
  g.stage = "ballot";
  g.victim = v;
  assert.equal((await pack.packChoices(g, hunter)).label, "Noop");
  assert.deepEqual(await resolve("ballot", { [hunter]: a }), [v]);
  g.victim = hunter;
  assert.equal((await pack.packChoices(g, hunter)).label, "Shoot");
  assert.deepEqual(
    await resolve("ballot", { [hunter]: a }),
    g.alive.filter((p) => p === hunter || p === a),
  );
});

test("Moderator victory calls for every combination of living seats", async (t) => {
  const { g, a, b, v, u, w, seer, hunter, witch } = await table(t);
  const players = g.alive;
  for (let mask = 0; mask < 256; mask++) {
    g.alive = players.filter((_, i) => mask & (1 << i));
    const playing = [
      [a, b],
      [v, u, w],
      [seer, hunter, witch],
    ].every((group) => group.some((p) => g.alive.includes(p)));
    assert.equal(await c.victoryCheck(g), playing ? "continue" : "finish");
  }
});

test("Browser Pack inputs round-trip through the Python registry, audit and challenge", async (t) => {
  const proc = spawn(
    "python3",
    [
      "-B",
      "-u",
      "-c",
      `
import json,sys
from application.backend.registry import Registry
registry=Registry()
for line in sys.stdin:
    actor,cmd=json.loads(line)
    registry.advance(actor,cmd,10)
    print(json.dumps(registry.inspect(cmd["game"])))
`,
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  t.after(() => proc.stdin.end());
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const id = "pack-e2e",
    clear = c.temporaryKeys(id);
  t.after(clear);
  let g = { id, turn: 1 };
  const actors = Array.from(
    { length: 9 },
    (_, i) => "0x" + String(i + 1).padStart(40, "0"),
  );
  async function send(actor, action, value) {
    proc.stdin.write(
      JSON.stringify([
        actor,
        {
          turn: g.turn,
          version: 1,
          game: id,
          stake: 0,
          fee: 0,
          capacity: 9,
          action,
          value,
        },
      ]) + "\n",
    );
    g = JSON.parse((await lines.next()).value);
  }
  for (const p of actors)
    await send(p, p === actors[0] ? "create" : "join", await c.register(id, p));
  for (const p of actors) await send(p, "draw", await c.draw(g, p));
  const mod = g.moderator;
  const { automaticPayload } = await server.ssrLoadModule(
    "/application/frontend/automatic.ts",
  );
  const moderate = async (action) =>
    send(mod, action, await automaticPayload(g, mod, action));
  await assert.rejects(automaticPayload(g, mod, "audit"), /audit phase/);
  await assert.rejects(
    automaticPayload(g, g.alive[0], "deal"),
    /Moderator required/,
  );
  await moderate("deal");
  const byRole = {};
  for (const p of g.alive) {
    (byRole[await c.role(g, p)] ??= []).push(p);
    await send(p, "confirm");
  }
  const {
    W: [a, b],
    V: [v],
    S: [s],
    H: [h],
    C: [witch],
  } = byRole;
  async function step(choices) {
    for (const p of new Set([...Object.keys(choices), ...g.pending])) {
      const raw = choices[p] ?? "-";
      await send(
        p,
        "move",
        await c.move(g, p, g.keys[raw] ? String(c.seats(g).indexOf(raw)) : raw),
      );
    }
    await moderate("kill");
  }
  await step({ [b]: v, [a]: witch, [s]: a });
  assert.equal((await pack.packChoices(g, witch)).prey, v);
  await step({ [witch]: "+" });
  await step({});
  assert.deepEqual(g.fallen, []);
  await moderate("check");
  for (const p of g.alive) await send(p, "vote", a);
  await step({});
  await moderate("check");
  await step({ [b]: h, [s]: b });
  assert.equal((await pack.packChoices(g, witch)).prey, undefined);
  await step({});
  await step({ [h]: b });
  await moderate("check");
  await moderate("audit");
  assert.equal(g.result.winner, "village");
  await send(v, "challenge");
  assert.deepEqual(g.challenges, [v]);
});
