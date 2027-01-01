import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";
export async function archiveDigest(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex") + "  snapshot.tar.gz\n";
}
export async function verifyArchive(dir) {
  const actual = await archiveDigest(dir + "/snapshot.tar.gz");
  if (actual !== readFileSync(dir + "/SHA256SUMS", "utf8"))
    throw Error(
      "Snapshot checksum mismatch. Restore the original archive and checksum.",
    );
}

export function machineHash(image) {
  // Hash the stored snapshot in the same emulator generation as the validator.
  const result = execFileSync(
    "docker",
    [
      "run",
      "--rm",
      "--network",
      "none",
      "--entrypoint",
      "sh",
      "-v",
      resolve(image) + ":/image:ro",
      "cartesi/rollups-runtime:0.12.0-beta.1@sha256:8f2572418b4aa0a1bf32f2833faa5892536df9c1c36a8af87071afa36908be54",
      "-c",
      "cartesi-machine --load=/image --initial-hash --max-mcycle=99999999999 2>&1",
    ],
    { encoding: "utf8" },
  );
  const hash = result.match(/^\d+: (0x[a-f0-9]{64})$/m)?.[1];
  if (!hash) throw Error("Missing machine hash");
  return hash;
}
