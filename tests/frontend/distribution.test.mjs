import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveDigest } from "../../infrastructure/deployment/archive.mjs";
import {
  install,
  pinnedPlan,
  releaseURL,
} from "../../infrastructure/deployment/release.mjs";
import { releaseSettings } from "../../infrastructure/deployment/settings.mjs";
import {
  register,
  validatorEnv,
  matchingRegistration,
} from "../../infrastructure/deployment/validator.mjs";
const release = {
  repository: "sample/moonfall",
  tag: "v1.0.0-testnet",
  hash: "0x" + "a".repeat(64),
};
const operator = "0x" + "b".repeat(40);
const plan = pinnedPlan("testnet", { operator }, release);
const result = {
  app: "0x" + "1".repeat(40),
  consensus: "0x" + "2".repeat(40),
  exists: true,
};
const row = {
  name: "moonfall",
  enabled: true,
  consensus_type: "PRT",
  iapplication_address: result.app,
  iconsensus_address: result.consensus,
  iinputbox_address: plan.inputBox,
  template_hash: plan.hash,
};
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "moonfall-install-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("release pins are network specific and cannot redirect downloads", (t) => {
  const path = temp(t) + "/.env";
  writeFileSync(
    path,
    "TESTNET_REPOSITORY=sample/moonfall\nTESTNET_RELEASE=v1.0.0-testnet\n",
  );
  assert.deepEqual(
    releaseSettings("testnet", { TESTNET_MACHINE_HASH: release.hash }, path),
    release,
  );
  assert.equal(
    releaseURL("testnet", release),
    "https://github.com/sample/moonfall/releases/download/v1.0.0-testnet/",
  );
  for (const edit of [
    { repository: "../.." },
    { repository: "user@host/path" },
    { tag: "latest" },
    { tag: "v1.0.0-mainnet" },
  ])
    assert.throws(() => releaseURL("testnet", { ...release, ...edit }));
  assert.throws(() => pinnedPlan("testnet", { operator }, {}), /MACHINE_HASH/);
});
test("release installation stages, checks and reuses a real tar without replacing a changed machine", async (t) => {
  const dir = temp(t);
  mkdirSync(dir + "/files");
  writeFileSync(dir + "/files/config.json", "image");
  writeFileSync(dir + "/manifest.json", JSON.stringify(plan));
  const archive = dir + "/snapshot.tar.gz";
  execFileSync("tar", ["-czf", archive, "-C", dir + "/files", "."]);
  writeFileSync(dir + "/SHA256SUMS", await archiveDigest(archive));
  const options = {
    root: dir + "/cache",
    fetchFile: (url, to) => copyFileSync(dir + "/" + url.split("/").at(-1), to),
    hashImage: (path) =>
      readFileSync(path + "/config.json", "utf8") === "image"
        ? plan.hash
        : "wrong",
  };
  for (const field of ["operator", "token", "portal"]) {
    const changed = structuredClone(plan);
    changed.assets[field] = result.app;
    writeFileSync(dir + "/manifest.json", JSON.stringify(changed));
    await assert.rejects(install(plan, release, options), /does not match/);
  }
  writeFileSync(dir + "/manifest.json", JSON.stringify(plan));
  await assert.rejects(
    install(plan, release, { ...options, hashImage: () => "wrong" }),
    /hash mismatch/,
  );
  assert.equal(existsSync(options.root + "/" + plan.hash), false);
  const image = await install(plan, release, options);
  options.fetchFile = () => assert.fail("fetched again");
  assert.equal(await install(plan, release, options), image);
  writeFileSync(image + "/config.json", "changed");
  await assert.rejects(install(plan, release, options), /hash mismatch/);
  writeFileSync(options.root + "/" + plan.hash + "/snapshot.tar.gz", "broken");
  await assert.rejects(install(plan, release, options), /checksum mismatch/);
});
test("extraction rejects links and parent paths even in a checksummed archive", (t) => {
  const dir = temp(t);
  for (const [i, name] of ["../escape", "link"].entries()) {
    const archive = dir + "/bad.tar.gz";
    execFileSync("python3", [
      "-c",
      `import tarfile,sys
with tarfile.open(sys.argv[1],"w:gz") as t:
 m=tarfile.TarInfo(sys.argv[2])
 if m.name=="link":
  m.type=tarfile.SYMTYPE
  m.linkname="../escape"
 t.addfile(m)`,
      archive,
      name,
    ]);
    assert.throws(
      () =>
        execFileSync(
          "python3",
          ["infrastructure/deployment/unpack.py", archive, dir + "/out" + i],
          { stdio: "pipe" },
        ),
      /Unsafe/,
    );
    assert.equal(existsSync(dir + "/escape"), false);
  }
});
test("validator fails closed on mixed settings and requires separate signer files", (t) => {
  const dir = temp(t);
  for (const f of ["claimer", "prt"]) writeFileSync(dir + "/" + f, "fixture");
  const env = {
    CARTESI_DATABASE_CONNECTION: "db",
    CARTESI_BLOCKCHAIN_HTTP_ENDPOINT: "https://rpc.invalid",
    CARTESI_AUTH_PRIVATE_KEY_FILE: dir + "/claimer",
    CARTESI_PRT_AUTH_PRIVATE_KEY_FILE: dir + "/prt",
  };
  const config = validatorEnv(plan, env);
  assert.equal(config.CARTESI_BLOCKCHAIN_ID, "11155111");
  assert.equal(config.CARTESI_INSPECT_ADDRESS, "127.0.0.1:10012");
  assert.equal(config.CARTESI_PRT_AUTH_KIND, "private_key_file");
  assert.throws(
    () => validatorEnv(plan, { ...env, CARTESI_BLOCKCHAIN_ID: "1" }),
    /Conflicting/,
  );
  assert.throws(
    () =>
      validatorEnv(plan, {
        ...env,
        CARTESI_FEATURE_MACHINE_HASH_CHECK_ENABLED: "false",
      }),
    /Conflicting/,
  );
  assert.throws(
    () =>
      validatorEnv(plan, {
        ...env,
        CARTESI_PRT_AUTH_PRIVATE_KEY_FILE: dir + "/claimer",
      }),
    /separate/,
  );
});
test("validator checks the DB on every start and registers only once", () => {
  let rows = [];
  const calls = [];
  const cli = (...args) => {
    calls.push(args);
    if (args[1] === "register") rows = [row];
    if (args[1] === "list") return JSON.stringify(rows);
  };
  for (let i = 0; i < 2; i++) register(plan, result, "/image", {}, cli);
  assert.deepEqual(calls.slice(0, 3), [
    ["db", "init"],
    ["db", "check-version"],
    ["app", "list"],
  ]);
  assert.deepEqual(
    calls.filter((args) => args[1] === "register"),
    [
      [
        "app",
        "register",
        "--prt",
        "-n",
        "moonfall",
        "-a",
        result.app,
        "-t",
        "/image",
      ],
    ],
  );
  for (const edit of [
    { enabled: false },
    { consensus_type: "AUTHORITY" },
    { template_hash: "bad" },
    { iconsensus_address: result.app },
    { iinputbox_address: "bad" },
  ])
    assert.throws(
      () => matchingRegistration([{ ...row, ...edit }], plan, result),
      /conflict/,
    );
  assert.throws(
    () => register(plan, { ...result, exists: false }, "/image", {}, cli),
    /not deployed/,
  );
});
