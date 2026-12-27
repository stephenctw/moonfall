import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { profileStore } from "../../infrastructure/networking/profiles.mjs";

test("relay restarts retain only aliases and avatars scoped to the application", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "moonfall-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const app = "0x" + "12".repeat(20);
  const profile = { names: { one: "Lily" }, avatars: { one: "🐈" } };
  profileStore(app, dir).save({
    id: "oak",
    ...profile,
    chat: "hello",
    signature: "private",
  });
  assert.deepEqual(profileStore(app, dir).read("oak"), profile);
  assert.equal(
    profileStore("0x" + "34".repeat(20), dir).read("oak"),
    undefined,
  );
});
