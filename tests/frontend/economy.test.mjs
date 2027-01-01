import test from "node:test";
import assert from "node:assert/strict";
import {
  preview,
  minimumStake,
  validTerms,
} from "../../application/economy.ts";

test("Net returns include gas for both factions and the moderator", () => {
  assert.deepEqual(preview(9, 2500, 50), {
    host: 100,
    moderator: 100,
    village: 100,
    wolf: 100,
    losingVillage: -275,
    losingWolf: -1025,
  });
  assert.deepEqual(preview(6, 2500, 100), {
    host: 100,
    moderator: 200,
    village: 200,
    wolf: 200,
    losingVillage: -400,
    losingWolf: -2200,
  });
  assert.equal(minimumStake(9, 600), 30000);
  for (const size of [6, 9]) {
    for (let stake = 2500; stake <= 20000; stake += 100) {
      const fee = stake / (size === 9 ? 50 : 25);
      assert.ok(validTerms(size, stake, fee));
      assert.equal(validTerms(size, stake, fee + 1), false);
      const { host, moderator, village, wolf, losingWolf, losingVillage } =
        preview(size, stake, fee);
      const wolves = size === 9 ? 2 : 1;
      const villageSize = size - 1 - wolves;
      for (const total of [
        moderator + wolves * wolf + villageSize * losingVillage,
        moderator + wolves * losingWolf + villageSize * village,
      ])
        assert.equal(total + size * (host + fee), 0);
    }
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
