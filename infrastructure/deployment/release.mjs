import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { machineHash, verifyArchive } from "./archive.mjs";
import { planFor } from "./protocol.mjs";

export function releaseURL(network, { repository, tag }) {
  if (
    !/^[\w-]+\/[\w.-]+$/.test(repository) ||
    repository.split("/").some((x) => x === "." || x === "..")
  )
    throw Error("Expected a GitHub owner/repository");
  if (
    !/^v\d+\.\d+\.\d+-(testnet|mainnet)$/.test(tag) ||
    !tag.endsWith("-" + network)
  )
    throw Error("Expected a release such as v1.0.0-" + network);
  return "https://github.com/" + repository + "/releases/download/" + tag + "/";
}

function download(url, dest) {
  execFileSync(
    "curl",
    [
      "--disable",
      "--proto",
      "=https",
      "--fail",
      "--silent",
      "--show-error",
      "--location",
      "--retry",
      "2",
      "--max-time",
      "600",
      "--max-filesize",
      "2147483648",
      "--output",
      dest,
      url,
    ],
    { stdio: "inherit" },
  );
}

export function pinnedPlan(network, profile, release) {
  if (!release.hash)
    throw Error(
      "Pin " +
        network.toUpperCase() +
        "_MACHINE_HASH from the reviewed release",
    );
  return planFor(network, profile.operator, release.hash);
}

// Never replace a locally built snapshot or an existing validator's image.
export async function install(
  plan,
  release,
  {
    root = resolve(".moonfall", plan.name),
    fetchFile = download,
    hashImage = machineHash,
  } = {},
) {
  const url = releaseURL(plan.name, release);
  const dest = resolve(root, plan.hash);
  mkdirSync(root, { recursive: true });
  const tmp = mkdtempSync(root + "/.fetch-");
  try {
    const cached = existsSync(dest);
    const dir = cached ? dest : tmp;
    if (!cached) {
      for (const file of ["manifest.json", "SHA256SUMS", "snapshot.tar.gz"])
        await fetchFile(url + file, dir + "/" + file);
    }
    if (
      !isDeepStrictEqual(
        JSON.parse(readFileSync(dir + "/manifest.json", "utf8")),
        plan,
      )
    )
      throw Error(
        "Release does not match the configured network, operator and machine hash",
      );
    await verifyArchive(dir);
    const image = dir + "/image";
    const unpacked = existsSync(image);
    const check = unpacked ? image : tmp + "/image";
    if (!unpacked)
      execFileSync(
        "python3",
        [
          "-B",
          "infrastructure/deployment/unpack.py",
          dir + "/snapshot.tar.gz",
          check,
        ],
        { stdio: "inherit" },
      );
    if (hashImage(check) !== plan.hash) throw Error("Machine hash mismatch");
    if (!cached) renameSync(tmp, dest);
    else if (!unpacked) renameSync(check, image);
    return dest + "/image";
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function selectBuild(plan) {
  const latest = resolve(".moonfall", plan.name, "latest.json");
  writeFileSync(latest + ".tmp", JSON.stringify(plan, null, 2) + "\n");
  renameSync(latest + ".tmp", latest);
}
