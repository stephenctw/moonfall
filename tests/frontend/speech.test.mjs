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
