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
