// Smoke-test the built sites without a wallet, public RPC, or funded signer.
import { build, createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
for (const key of Object.keys(process.env))
  if (key.startsWith("VITE_")) delete process.env[key];
const browser = await chromium.launch();
const root = "application/frontend";
const folder = mkdtempSync(join(tmpdir(), "moonfall-smoke-"));
try {
  for (const id of ["11155111", "1"]) {
    Object.assign(process.env, {
      VITE_CHAIN_ID: id,
      VITE_APP: "0x" + "1".repeat(40),
      VITE_OPERATOR: "0x" + "2".repeat(40),
      VITE_NODE_URL: "https://node.invalid",
      VITE_RPC_URL: "https://rpc.invalid",
    });
    const { output } = await build({
      root,
      mode: "production",
      base: "./",
      envFile: false,
      logLevel: "error",
      build: { write: false },
    });
    const files = new Map(output.map((f) => ["/" + f.fileName, f]));
    const page = await browser.newPage({
      viewport: { width: 360, height: 800 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.routeWebSocket("**/*", () => {});
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://game.invalid") return route.abort();
      if (!url.pathname.startsWith("/moonfall/")) return route.abort();
      const file = files.get(
        url.pathname === "/moonfall/"
          ? "/index.html"
          : url.pathname.replace(/^\/moonfall\//, "/"),
      );
      if (!file) return route.fulfill({ status: 404 });
      const type = file.fileName.split(".").at(-1);
      return route.fulfill({
        contentType: {
          js: "text/javascript",
          html: "text/html",
          css: "text/css",
          png: "image/png",
        }[type],
        body: file.type === "chunk" ? file.code : Buffer.from(file.source),
      });
    });
    await page.goto("https://game.invalid/moonfall/");
    await page
      .getByText(
        id === "1" ? "Ethereum mainnet · Real CTSI" : "Dave · Sepolia",
        { exact: true },
      )
      .waitFor();
    await page.getByRole("link", { name: "Powered by Cartesi" }).waitFor();
    await page.getByText("Connect MetaMask", { exact: true }).waitFor();
    await page.locator(".language-bar > .language").click();
    await page.getByText("連接 MetaMask", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.lang),
      "zh-Hant",
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.deepEqual(errors, []);
    await page.goto("https://game.invalid/moonfall/?view=learn");
    await page.getByRole("button", { name: /4 · 結算/ }).click();
    await page.getByText(/2,880/).waitFor();
    await page.getByRole("button", { name: "公佈 2" }).click();
    await page.getByText(/2,800/).waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Production site smoke passed ·", id);
  }
  for (const key of Object.keys(process.env))
    if (key.startsWith("VITE_")) delete process.env[key];
  const server = await createServer({
    root,
    mode: "devnet",
    envFile: false,
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    await server.listen();
    const origin = "http://127.0.0.1:" + server.httpServer.address().port;
    const file = join(folder, "game.json");
    execFileSync("python3", [
      "-m",
      "tests.backend.playground",
      "pack",
      "--save",
      file,
    ]);
    const raw = readFileSync(file, "utf8");
    const post = (body, source = origin) =>
      fetch(origin + "/verify-match", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: source },
        body,
      });
    assert.equal((await post(raw, "https://other.invalid")).status, 400);
    const summary = await (await post(raw)).json();
    assert.equal(summary.winner, "wolf");
    const game = JSON.parse(raw);
    game.result.payouts.deployer++;
    assert.equal((await post(JSON.stringify(game))).status, 422);
    console.log(
      "Local verifier · accepted Pack, rejected cross-origin and changed payouts",
    );
  } finally {
    await server.close();
  }
} finally {
  await browser.close();
  rmSync(folder, { recursive: true, force: true });
}
