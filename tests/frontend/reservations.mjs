import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { hexToString } from "viem";

// These disposable wallets can only sign the off-chain reservation message.
export async function namedRoom(browser, url) {
  const room = "names-" + Date.now();
  const pages = [];
  const messages = [];
  const duplicateKeys = [];
  async function visit() {
    const page = await browser.newPage();
    pages.push(page);
    page.on("console", (m) => {
      if (m.text().includes("same key")) duplicateKeys.push(m.text());
    });
    page.setDefaultTimeout(15000);
    const wallet = privateKeyToAccount(generatePrivateKey());
    await page.exposeFunction("walletRequest", async ({ method, params }) => {
      if (method === "eth_requestAccounts") return [wallet.address];
      assert.equal(method, "personal_sign");
      const message = hexToString(params[0]);
      assert.ok(message.startsWith("Moonfall waiting room only / "));
      assert.ok(message.includes(" / " + room + " / "));
      assert.equal(params[1], wallet.address.toLowerCase());
      messages.push(message);
      return wallet.signMessage({ message });
    });
    await page.addInitScript(() => {
      window.ethereum = {
        on() {},
        removeListener() {},
        request: window.walletRequest,
      };
    });
    await page.goto(url);
    await page.getByRole("button", { name: "Connect MetaMask" }).click();
    return page;
  }
  try {
    const host = await visit();
    await host.getByPlaceholder("pine-hollow").fill(room);
    const create = host.getByRole("button", { name: "Create room" });
    await create.click();
    await host.getByRole("alert").filter({ hasText: "Enter 1–20" }).waitFor();
    assert.equal(messages.length, 0);
    await host.getByLabel("Avatar").selectOption("🌲");
    await host.getByLabel("Display name").fill("Moon Lily");
    await create.click();
    await host.getByText("1/6 ready").waitFor();
    await host.getByText(/Invite friends/).click();
    await host.getByLabel("Spectator link").check();
    const link = await host.getByLabel("Room link").inputValue();
    assert.equal(new URL(link).searchParams.get("room"), room);
    const spectator = await browser.newPage();
    try {
      await spectator.goto(link);
      await spectator.getByText("1/6 ready").waitFor();
      assert.match(await spectator.locator(".seats").innerText(), /🌲/);
      assert.equal(
        await spectator
          .getByRole("button", { name: "Join room", exact: true })
          .isEnabled(),
        false,
      );
    } finally {
      await spectator.close();
    }
    const guest = await visit();
    await guest.locator(".room").filter({ hasText: room }).click();
    const join = guest.getByRole("button", { name: "Join room" });
    await guest.getByLabel("Display name").fill("moon lily");
    await join.click();
    await guest
      .getByRole("alert")
      .filter({ hasText: "already taken" })
      .waitFor();
    assert.equal(messages.length, 1);
    await guest.getByLabel("Display name").fill("小月");
    await join.click();
    for (const page of pages) {
      await page.getByText("2/6 ready").waitFor();
      assert.match(await page.locator(".seats").innerText(), /Moon Lily/);
      assert.match(await page.locator(".seats").innerText(), /小月/);
    }
    assert.equal(messages.length, 2);
    assert.match(messages[0], / \/ Moon Lily \/ /);
    assert.match(messages[1], / \/ 小月 \/ /);
    assert.deepEqual(duplicateKeys, []);
    console.log("Signed multiplayer names passed");
  } finally {
    await Promise.all(pages.map((p) => p.close()));
  }
}
