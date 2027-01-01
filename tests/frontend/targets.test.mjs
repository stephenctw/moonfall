import { test } from "node:test";
import assert from "node:assert/strict";
import { turnTargets } from "../../application/frontend/targets.ts";

test("wallet and solo turns share Classic targets, voting cutoffs and runoffs", () => {
  const g = {
    alive: ["a", "b", "c"],
    pending: ["a"],
    capacity: 6,
    phase: "night",
    deadline: 150,
    vote_opens: 0,
  };
  assert.deepEqual(turnTargets(g, "a", "W", 120), ["b", "c"]);
  for (const [who, role, now] of [
    ["b", "W", 120],
    ["a", "V", 120],
    ["a", "W", 150],
  ])
    assert.deepEqual(turnTargets(g, who, role, now), []);
  assert.deepEqual(turnTargets({ ...g, capacity: 9 }, "a", "W", 120), []);
  const vote = { ...g, phase: "vote", vote_opens: 100, candidates: ["a", "c"] };
  assert.deepEqual(turnTargets(vote, "a", "V", 99), []);
  assert.deepEqual(turnTargets(vote, "a", "V", 100), vote.candidates);
});
