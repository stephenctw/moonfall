// Real browser wallets and reservation relay. Cartesi balance reads are fixtures.
// Signing an input must never be necessary to find a match or confirm readiness.
import { chromium } from "playwright";
import { createServer } from "vite";
import { WebSocketServer } from "ws";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { stringToHex, hexToString } from "viem";
import assert from "node:assert/strict";
import { waitingRelay } from "../../infrastructure/networking/waiting.mjs";
import assets from "../../infrastructure/tokens/assets.json" with { type: "json" };

const app = "0x" + "a".repeat(40);
const host = "127.0.0.1";
const port = Number(process.env.MOONFALL_TEST_PORT || 15173) + 2;
const url = "http://" + host + ":" + port;
for (const key of Object.keys(process.env))
  if (key.startsWith("VITE_")) delete process.env[key];
process.env.VITE_APP = app;
process.env.VITE_NODE_URL = url + "/fixture";
const site = await createServer({
  root: "application/frontend",
  envFile: false,
  server: { host, port, strictPort: true, hmr: false },
});
await site.listen();
const ws = new WebSocketServer({ host, port: port + 100 });
ws.on(
  "connection",
  waitingRelay(app, async () => false),
);
const browser = await chromium.launch();
const pages = [],
  errors = [];
let signatures = 0;
try {
  for (let i = 0; i < 6; i++) {
    const wallet = privateKeyToAccount(generatePrivateKey());
    const page = await browser.newPage({
      viewport: { width: 390, height: 850 },
    });
    pages.push(page);
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.exposeFunction("requestWallet", async ({ method, params }) => {
      if (method === "eth_requestAccounts") return [wallet.address];
      if (method !== "personal_sign") {
        errors.push(method);
        throw Error("Unexpected wallet request");
      }
      signatures++;
      return wallet.signMessage({ message: hexToString(params[0]) });
    });
    await page.addInitScript(() => {
      window.ethereum = {
        on() {},
        removeListener() {},
        request: window.requestWallet,
      };
    });
    await page.route("**/fixture/**", (route) => {
      const raw = route.request().postData() || "";
      if (raw.startsWith("?")) {
        const q = JSON.parse(raw.slice(1));
        const balances = Object.fromEntries(
          [q.who, ...(q.wallets || [])].filter(Boolean).map((p) => [p, 2500]),
        );
        const data = {
          assets,
          balances,
          initial: 0,
          dust: {},
          locked: 0,
          nonce: 0,
          withdrawals: {},
          profit: "0",
          turns: [],
          games: [],
          cleared: [],
          page: 0,
          pageSize: 20,
          total: 0,
          exists: false,
        };
        return route.fulfill({
          json: { reports: [{ payload: stringToHex(JSON.stringify(data)) }] },
        });
      }
      const { id, method } = JSON.parse(raw);
      const result =
        method === "eth_getBlockByNumber"
          ? { number: "0x1", timestamp: "0x1", transactions: [] }
          : method === "cartesi_getApplication"
            ? {
                data: {
                  iapplication_address: app,
                  enabled: true,
                  status: "OK",
                  last_input_check_block: "0x1",
                },
              }
            : "0x1";
      return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
    });
    await page.goto(url);
    await page.getByRole("button", { name: "Connect MetaMask" }).click();
    await page
      .locator(".l2-strip")
      .getByText(/L2 available · 2500/)
      .waitFor();
    await page.getByLabel("Display name").fill("Guest " + i);
    if (i)
      await page
        .locator(".room")
        .filter({ hasText: "quick-" })
        .first()
        .waitFor();
    await page.getByRole("button", { name: "Quick match" }).click();
    await page.getByText(i + 1 + "/6 ready", { exact: true }).waitFor();
  }
  const start = pages[0].getByRole("button", { name: "Start registration" });
  await start.waitFor();
  assert.ok(await start.isDisabled());
  for (const page of pages) {
    await page.getByText(/6\/6 funded/).waitFor();
    await page.getByRole("button", { name: "I’m ready" }).click();
    await page.getByText("Undo readiness").waitFor();
  }
  await start.click();
  await pages[0].getByText("Cancel", { exact: true }).click();
  await pages[2].getByText("Undo readiness").click();
  await pages[0].getByText(/5\/6 confirmed/).waitFor();
  assert.ok(await start.isDisabled());
  assert.equal(signatures, 6);
  assert.deepEqual(errors, []);
  console.log(
    "Six mobile wallets matched and confirmed with no transaction prompts",
  );
} catch (e) {
  console.error(errors, await pages.at(-1)?.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
  ws.close();
  await site.close();
}
