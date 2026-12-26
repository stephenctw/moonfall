import test from "node:test";
import assert from "node:assert/strict";
import { discuss, reply } from "../../application/frontend/discussion.ts";

const alive = ["Rowan", "Elm", "Sage", "Iris"];
const ballot = { alive, candidates: alive, turn: 8, revotes: 0, victim: "Ash" };
const name = (p) => p;
test("only living bots speak and their suspicions match their votes", () => {
  for (const humans of [[], ["Rowan"], ["Rowan", "Elm"]]) {
    const { lines, choices } = discuss(ballot, humans, {}, name, () => 0);
    assert.equal(lines.length, alive.length - humans.length);
    assert.ok(lines[0].text.includes("Ash"));
    assert.equal(lines[1].actor, choices[lines[0].actor]);
    for (const { actor, text } of lines) {
      assert.ok(alive.includes(actor) && !humans.includes(actor));
      assert.ok(alive.includes(choices[actor]) && choices[actor] !== actor);
      assert.ok(text.includes(choices[actor]));
    }
  }
});
test("revotes respect the shortlist and bots can answer a player", () => {
  const previous = { Rowan: "Elm", Elm: "Sage", Sage: "Iris", Iris: "Rowan" };
  const candidates = ["Rowan", "Elm"];
  const { lines, choices } = discuss(
    { ...ballot, candidates, revotes: 1 },
    candidates,
    previous,
    name,
    () => 0,
  );
  assert.deepEqual(Object.keys(choices), ["Sage", "Iris"]);
  assert.ok(Object.values(choices).every((p) => candidates.includes(p)));
  assert.ok(lines.some((l) => l.text.includes("off the ballot")));
  assert.equal(reply("Elm?", choices, name), undefined);
  assert.equal(reply("SAGE?", choices, name).actor, "Sage");
  assert.ok(reply("Sage?", choices, name).text.includes(choices.Sage));
});
