import test from "node:test";
import assert from "node:assert/strict";
import { summary } from "../../application/frontend/timeline.ts";

test("both languages render orders, votes and absent payloads without interpreting them as victim reports", () => {
  const name = (s) => s;
  for (const zh of [false, true]) {
    for (const action of [
      "join",
      "draw",
      "vote",
      "check",
      "confirm",
      "timeout",
      "move",
    ])
      assert.ok(
        summary({ action, actor: "seat", value: null }, name, zh).includes(
          "seat",
        ),
      );
    assert.match(
      summary(
        { action: "kill", actor: "mod", value: { fallen: ["ash"] } },
        name,
        zh,
      ),
      /ash/,
    );
  }
});
