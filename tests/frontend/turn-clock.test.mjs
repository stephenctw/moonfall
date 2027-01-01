import { test } from "node:test";
import assert from "node:assert/strict";
import { TurnClock } from "../../application/frontend/turnClock.ts";
test("turn clock ignores wall-clock jumps, flags stalled reads and resyncs to the next block", () => {
  const c = new TurnClock();
  assert.equal(c.read(0).now, 0);
  c.observe(1000, 0);
  assert.equal(c.observe(1000, 7000).now, 1007);
  assert.equal(c.read(22000).stale, true);
  assert.equal(c.observe(1000, 46000).stale, true);
  assert.deepEqual(c.observe(1024, 47000), { now: 1024, stale: false });
  assert.throws(() => c.observe(NaN));
});
