import test from "node:test";
import assert from "node:assert/strict";
import { shortfall, eligible, funded } from "../../application/readiness.ts";
test("exact shortfall includes fractional CTSI and paid seats require whole credits", () => {
  const unit = 10n ** 18n;
  assert.equal(
    shortfall(2000n * unit + unit / 2n, 2500),
    499n * unit + unit / 2n,
  );
  assert.equal(shortfall(2600n * unit, 2500), 0n);
  const view = {
    balances: { a: 0, b: 2499, c: 2500 },
    dust: { a: "1", b: String(unit - 1n) },
  };
  assert.ok(funded(view, "a", 0));
  assert.ok(!funded(view, "b", 2500));
  assert.ok(funded(view, "c", 2500));
  assert.ok(!funded(view, "missing", 0));
  assert.ok(!eligible(["a", "b"], "c"));
  assert.ok(eligible([], "a"));
});

import { bestRoom, matchesReservation } from "../../application/readiness.ts";
test("quick match only fills compatible open tables and preserves confirmed seat order", () => {
  const a = {
    players: ["a"],
    capacity: 6,
    stake: 2500,
    fee: 0,
    discussion: 30,
    expires: 90,
    starting: 0,
  };
  const b = { ...a, players: ["a", "b"] };
  for (const change of [
    { stake: 0 },
    { capacity: 9 },
    { fee: 5 },
    { discussion: 15 },
    { players: ["a", "me"] },
    { starting: 100 },
    { expires: 8 },
    { invited: ["me"] },
  ])
    assert.equal(bestRoom([a, { ...b, ...change }], a, "me", 10), a);
  assert.equal(bestRoom([a, b], a, "me", 10), b);
  assert.ok(matchesReservation(b, { ...b, roster: b.players }));
  for (const change of [
    { stake: 0 },
    { fee: 1 },
    { capacity: 9 },
    { discussion: 0 },
    { roster: ["b", "a"] },
    { roster: undefined },
  ])
    assert.ok(!matchesReservation(b, { ...b, roster: b.players, ...change }));
});
