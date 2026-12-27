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
      [2, "400"],
      [9, "600"],
    ]) {
      await seat(i);
      await page
        .getByRole("button", {
          name:
            accounts[i].slice(0, 6).toLowerCase() +
            "…" +
            accounts[i].slice(-4).toLowerCase(),
        })
        .waitFor();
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
      if (process.argv.includes("--pending")) {
        const before = await page.evaluate(() => window.requests);
        await claim.click();
        await page
          .locator(".funds [role=status]")
          .filter({ hasText: /Voucher issued/ })
          .waitFor();
        assert.equal(await page.evaluate(() => window.requests), before);
        console.log("Pending voucher, no wallet prompt", i, amount);
      } else if (!process.argv.includes("--claim")) {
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
    const nickname = page.getByLabel("Display name");
    await nickname.fill("Captain");
    await page.getByPlaceholder("pine-hollow").fill("wallet-" + Date.now());
    const optIn = page.getByLabel("Auto-sign this game");
    await page.getByText("Create room").click();
    await page.getByText("1/6 ready", { exact: true }).waitFor();
    await seat(1);
    await nickname.fill("Guest 1");
    await page.getByText("Join room", { exact: true }).click();
    await page.getByText("2/6 ready", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Leave room" }).click();
    await page
      .locator(".room")
      .filter({ hasText: "wallet-" })
      .filter({ hasText: "1/6 ready" })
      .last()
      .click();
    for (let i = 1; i <= 5; i++) {
      await seat(i);
      await nickname.fill("Guest " + i);
      await page.getByRole("button", { name: "Join room" }).click();
      await page.getByText(i + 1 + "/6 ready", { exact: true }).waitFor();
    }
    await seat(0);
    await page.getByText("Start registration").click();
    assert.equal(await optIn.isChecked(), false);
    await optIn.check();
    await page.getByText("Cancel", { exact: true }).click();
    assert.equal(await page.evaluate(() => window.requests), 0);
    for (let i = 0; i <= 5; i++) {
      await seat(i);
      await page
        .getByRole("button", {
          name: i ? "Register seat" : "Start registration",
        })
        .click();
      assert.equal(await optIn.isChecked(), false);
      if (i >= 4) await optIn.check();
      if (i === 0) {
        await page
          .getByLabel("Optional backup passphrase")
          .fill("example test backup");
        const [backup] = await Promise.all([
          page.waitForEvent("download"),
          page.getByText("Continue to MetaMask").click(),
        ]);
        assert.ok(backup.suggestedFilename().endsWith(".json"));
      } else await page.getByText("Continue to MetaMask").click();
      if (i < 5)
        await page.getByText(i + 1 + "/6 seated", { exact: true }).waitFor();
      if (i === 0) {
        await page.getByText("Join chat").click();
        await page.getByText("Leave chat").waitFor();
      }
    }
    const checked = async (i) =>
      page.waitForFunction(
        (i) =>
          document.querySelectorAll(".seats h3")[i]?.textContent.includes("✓"),
        i,
      );
    await page.getByText("Draw the moderator").waitFor();
    await checked(5);
    assert.match(await page.locator(".seats").innerText(), /Captain/);
    await page.evaluate(() => {
      window.denyNext = true;
    });
    await seat(0);
    const retry = page.getByText("Retry draw opening");
    await retry.waitFor();
    await page.waitForTimeout(4000);
    assert.equal(await page.evaluate(() => window.requests), 7);
    await retry.click();
    await checked(0);
    for (let i = 1; i < 5; i++) {
      await seat(i);
      if (i < 4) await checked(i);
    }
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll(".seats article p")).some(
        (el) => el.textContent === "Moderator",
      ),
    );
    const moderator = await page
      .locator(".seats article p")
      .evaluateAll((nodes) =>
        nodes.findIndex((el) => el.textContent === "Moderator"),
      );
    if (moderator !== 4) await seat(moderator);
    await page.getByText("Check your role").waitFor();
    const players = [0, 1, 2, 3, 4, 5].filter((i) => i !== moderator);
    for (const i of players) {
      await seat(i);
      if (i !== players.at(-1)) await checked(i);
    }
    await page.getByText("Night falls").waitFor();
    await page.getByText(/Wallet activity.*Accepted/).waitFor();
    await page.getByText("Auto-sign on for this game").waitFor();
    assert.equal(await page.evaluate(() => window.requests), 15);
    await page
      .getByRole("button", { name: "Revoke auto-sign in MetaMask" })
      .click();
    await page.getByText("Manual signing · MetaMask").waitFor();
    assert.equal(await page.evaluate(() => window.requests), 16);
    await page.getByRole("button", { name: /Sleep|Hunt/ }).waitFor();
    if (await page.getByLabel("Target").count())
      await page.getByLabel("Target").selectOption({ index: 1 });
    await page.getByRole("button", { name: /Sleep|Hunt/ }).click();
    await page.waitForFunction(() => window.requests === 17);
    await page.waitForFunction(() => !document.querySelector("aside"));
    await page.getByRole("button", { name: /All rooms/ }).click();
    await page.getByPlaceholder("pine-hollow").fill("new-game");
    assert.equal(await optIn.count(), 0);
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
