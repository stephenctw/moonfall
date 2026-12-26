// Local end-to-end provider test. Uses an unlocked Anvil development address.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.requests = 0;
    window.ethereum = {
      on(event, fn) {
        if (event === "accountsChanged") window.changeAccount = fn;
      },
      removeListener() {},
      async request({ method, params = [] }) {
        if (method === "eth_accounts" && window.selected)
          return [window.selected];
        if (method === "eth_requestAccounts") method = "eth_accounts";
        if (method === "eth_sendTransaction") {
          window.requests++;
          if (window.denyNext) {
            window.denyNext = false;
            throw Object.assign(Error("Declined for test"), { code: 4001 });
          }
          params[0].gas ??= "0x493e0";
        }
        const response = await fetch("http://127.0.0.1:6751/anvil", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
        });
        const { result, error } = await response.json();
        if (error) throw Error(error.message);
        return result;
      },
    };
  });
  await page.goto("http://127.0.0.1:5174");
  await page.getByText("Connect MetaMask").click();
  await page.getByText("0xf39f…2266").waitFor();
  const accounts = await page.evaluate(() =>
    window.ethereum.request({ method: "eth_accounts" }),
  );
  const seat = async (i) =>
    page.evaluate((actor) => {
      window.selected = actor;
      window.changeAccount([actor]);
    }, accounts[i]);
  if (process.argv.includes("--earnings")) {
    for (const [i, amount] of [
      [2, "525"],
      [9, "100"],
    ]) {
      await seat(i);
      await page.locator(".funds summary").click();
      const profit = page.getByRole("button", {
        name: "Request profit withdrawal",
      });
      assert.equal(await profit.count(), i === 9 ? 1 : 0);
      const claim = page
        .getByRole("button", {
          name: new RegExp("Check and claim .*" + amount + " CTSI"),
        })
        .first();
      if (!process.argv.includes("--claim")) {
        await page.getByLabel("Amount in test CTSI").fill(amount);
        await (
          i === 9
            ? profit
            : page.getByRole("button", { name: "Request withdrawal" })
        ).click();
        await claim.waitFor();
        console.log("Requested voucher", i, amount);
      } else {
        await claim.click();
        await page
          .locator(".funds [role=status],aside[role=alert]")
          .filter({ hasText: /./ })
          .first()
          .waitFor();
        assert.match(
          await page.locator(".funds [role=status]").innerText(),
          /Claimed|Already claimed/,
        );
        console.log("Claimed voucher", i, amount);
      }
    }
  } else if (process.argv.includes("--claim")) {
    await page.locator(".funds summary").click();
    const claim = page
      .getByRole("button", { name: /Check and claim 42 CTSI/ })
      .first();
    await claim.click();
    await page
      .locator(".funds [role=status],aside[role=alert]")
      .filter({ hasText: /./ })
      .first()
      .waitFor();
    const result = await page.locator(".funds [role=status]").innerText();
    assert.match(result, /Claimed|Already claimed/);
    const prompts = await page.evaluate(() => window.requests);
    await claim.click();
    await page.getByText("Already claimed").waitFor();
    assert.equal(await page.evaluate(() => window.requests), prompts);
    console.log("Finalized withdrawal claimed and duplicate prevented");
  } else {
    await page.getByPlaceholder("pine-hollow").fill("wallet-" + Date.now());
    const optIn = page.getByLabel("Auto-sign this game");
    assert.equal(await optIn.isChecked(), false);
    await page.getByText("Create room").click();
    await page.getByText("Join chat").click();
    await page.getByText("Leave chat").waitFor();
    for (let i = 1; i <= 5; i++) {
      await seat(i);
      assert.equal(await optIn.isChecked(), false);
      if (i === 5) await optIn.check();
      await page.getByRole("button", { name: "Join room" }).click();
      await page.getByText("Join chat", { exact: true }).waitFor();
    }
    await page.getByText("Deal the roles").waitFor();
    await page.evaluate(() => {
      window.denyNext = true;
    });
    await seat(0);
    const retry = page.getByText("Retry role assignment");
    await retry.waitFor();
    await page.waitForTimeout(4000);
    assert.equal(await page.evaluate(() => window.requests), 7);
    await retry.click();
    await page.getByText("Check your role").waitFor();
    for (let i = 1; i <= 5; i++) {
      await seat(i);
      if (i < 5)
        await page.waitForFunction((count) => window.requests >= count, 8 + i);
      await page.waitForFunction(() => !document.querySelector("aside"));
    }
    await page.getByText("Night falls").waitFor();
    await page.getByText("Auto-sign on for this game").waitFor();
    assert.equal(await page.evaluate(() => window.requests), 12);
    await page
      .getByRole("button", { name: "Revoke auto-sign in MetaMask" })
      .click();
    await page.getByText("Manual signing · MetaMask").waitFor();
    assert.equal(await page.evaluate(() => window.requests), 13);
    await page.getByRole("button", { name: /Sleep|Hunt/ }).waitFor();
    if (await page.getByLabel("Target").count())
      await page.getByLabel("Target").selectOption({ index: 1 });
    await page.getByRole("button", { name: /Sleep|Hunt/ }).click();
    await page.waitForFunction(() => window.requests === 14);
    await page.waitForFunction(() => !document.querySelector("aside"));
    await page.getByRole("button", { name: /All rooms/ }).click();
    await page.getByPlaceholder("pine-hollow").fill("new-game");
    assert.equal(await optIn.isChecked(), false);
    assert.deepEqual(errors, []);
    console.log(
      "Wallet input accepted, room loaded, chat signature verified, refusal respected, manual and delegated confirmations, revocation and fresh opt-in verified",
    );
  }
} catch (e) {
  for (const page of browser.contexts()[0].pages())
    console.log(await page.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
}
