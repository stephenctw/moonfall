import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanName,
  available,
  seatNames,
} from "../../infrastructure/networking/names.ts";

test("trim and normalize public aliases while excluding control characters", () => {
  assert.equal(cleanName("  Jo    O’Neil  "), "Jo O’Neil");
  assert.equal(cleanName("小月"), "小月");
  assert.equal(cleanName("Sofía-2"), "Sofía-2");
  assert.equal(available(cleanName("Ｎｏｖａ"), ["nova"]), false);
  for (const raw of [
    "",
    "   ",
    "A\u202eB",
    "<img>",
    "a/b",
    "a".repeat(21),
    null,
    42,
  ])
    assert.equal(cleanName(raw), "");
});
test("names follow the two human seats after each possible moderator draw", () => {
  const players = ["a", "b", "c", "d", "e", "f"];
  for (const mod of players) {
    const humans = players.filter((p) => p !== mod).slice(0, 2);
    const roster = seatNames(players, humans, ["iris", "Rowan"]);
    assert.deepEqual(
      humans.map((p) => roster[p]),
      ["iris", "Rowan"],
    );
    assert.equal(
      new Set(Object.values(roster).map((n) => n.toLowerCase())).size,
      6,
    );
    assert.ok(roster[mod]);
  }
});
