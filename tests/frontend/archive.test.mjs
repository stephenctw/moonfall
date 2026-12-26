import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  archiveDigest,
  verifyArchive,
} from "../../infrastructure/deployment/archive.mjs";
test("deployment detects missing and altered archive bytes", async (t) => {
  const dir = mkdtempSync(tmpdir() + "/moonfall-digest-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = dir + "/snapshot.tar.gz";
  writeFileSync(path, "abc");
  await assert.rejects(verifyArchive(dir));
  writeFileSync(dir + "/SHA256SUMS", await archiveDigest(path));
  await verifyArchive(dir);
  writeFileSync(path, "abcd");
  await assert.rejects(verifyArchive(dir), /checksum mismatch/);
});
