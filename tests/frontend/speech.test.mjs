import test from "node:test";
import assert from "node:assert/strict";
import {
  canSpeak,
  canWhisper,
  lastWords,
} from "../../infrastructure/networking/speech.mjs";
test("night, last words and spectator permissions", () => {
  const g = {
    capacity: 9,
    keys: { a: 1, b: 1, c: 1 },
    alive: ["a", "b"],
    phase: "night",
    stage: "hunt",
    round: 1,
  };
  assert.ok(canWhisper(g, "a", "b"));
  assert.ok(!canWhisper(g, "c", "b"));
  assert.ok(!canSpeak(g, "a"));
  g.stage = "potion";
  assert.ok(!canWhisper(g, "a", "b"));
  Object.assign(g, { phase: "check", fallen: ["c"], eliminated_at: "resolve" });
  assert.ok(canSpeak(g, "c"));
  g.round++;
  assert.ok(!canSpeak(g, "c"));
  Object.assign(g, { eliminated_at: "vote", victim: "c", fallen: ["a", "c"] });
  assert.deepEqual(lastWords(g), ["c"]);
  g.phase = "vote";
  assert.ok(canSpeak(g, "a"));
  assert.ok(!canSpeak(g, "c"));
});

test("an assigned moderator is read-only even in setup, last words or stale seat lists", () => {
  const g = {
    capacity: 9,
    moderator: "m",
    keys: { m: 1, p: 1 },
    alive: ["m", "p"],
    round: 0,
    phase: "deal",
  };
  assert.ok(canSpeak(g, "p"));
  for (const phase of [
    "deal",
    "confirm",
    "night",
    "resolve",
    "check",
    "vote",
    "audit",
    "closed",
  ]) {
    Object.assign(g, {
      phase,
      stage: "hunt",
      fallen: ["m"],
      round: ["deal", "confirm"].includes(phase) ? 0 : 1,
    });
    assert.equal(canSpeak(g, "m"), false);
    assert.equal(canWhisper(g, "m", "p"), false);
    assert.equal(canWhisper(g, "p", "m"), false);
  }
});

test("living players get exclusive time then an open floor", () => {
  const g = {
    phase: "vote",
    round: 1,
    alive: ["a", "b", "c", "d"],
    keys: { a: 1, b: 1, c: 1, d: 1, m: 1 },
    moderator: "m",
    vote_opens: 160,
    discussion: 60,
  };
  for (let i = 0; i < 40; i++)
    for (const p of Object.keys(g.keys))
      assert.equal(canSpeak(g, p, 100 + i), p === g.alive[Math.floor(i / 10)]);
  for (const p of g.alive) assert.ok(canSpeak(g, p, 140));
  assert.ok(!canSpeak(g, "m", 145));
  assert.ok(canSpeak({ ...g, revotes: 1 }, "b", 100));
});
