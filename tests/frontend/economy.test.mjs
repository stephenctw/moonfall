import test from "node:test";
import assert from "node:assert/strict";
import {
  preview,
  minimumStake,
  validTerms,
} from "../../application/economy.ts";

test("Pack previews the lower whole-token share after gas", () => {
  assert.deepEqual(preview(9, 2500, 100), {
    host: 100,
    moderator: 200,
    village: 533,
    wolf: 6800,
  });
  assert.deepEqual(preview(6, 2500, 100), {
    host: 100,
    moderator: 200,
    village: 300,
    wolf: 1800,
  });
  assert.equal(minimumStake(9, 600), 15000);
  for (let stake = 2500; stake <= 20000; stake += 100) {
    const fee = stake / 25;
    assert.ok(validTerms(9, stake, fee));
    assert.equal(validTerms(9, stake, fee + 1), false);
    const { host, moderator, village, wolf } = preview(9, stake, fee);
    const pot = 9 * (stake - host) - (moderator + stake + fee);
    assert.equal(2 * (wolf + stake + fee), pot);
    assert.equal(6 * (village + stake + fee), pot - (pot % 6));
  }
});

test("free play and malformed room terms", () => {
  for (const size of [6, 9]) {
    assert.ok(validTerms(size, 0, 0));
    for (const [stake, cost] of [
      [0, 1],
      [2500, 0],
      [2400, 1],
      [2501, 1],
      [20100, 1],
      [2500, -1],
      [2500, 0.1],
      ["2500", 1],
      [2500, NaN],
    ]) {
      assert.equal(validTerms(size, stake, cost), false);
    }
  }
  assert.equal(validTerms(8, 2500, 1), false);
});
