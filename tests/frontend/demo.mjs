import { namedRoom } from "./reservations.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";

async function play(context, url, mode, count) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(90000);
  page.on("request", (r) => {
    if (["/demo", "/play", "/inspect"].includes(new URL(r.url()).pathname))
      errors.push(r.url());
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 180));
  });
  const button = (name) => page.getByRole("button", { name });
  const report = button("Challenge result");
  try {
    await page.goto(url);
    const credit = page.getByRole("link", { name: "Powered by Cartesi" });
    await credit.waitFor();
    assert.equal(await credit.getAttribute("href"), "https://cartesi.io/");
    const initial = await page.evaluate(() => JSON.stringify(localStorage));
    const feed = page.getByRole("log", { name: "Village discussion" });
    const panel = page.locator(".inspector pre");
    await button(mode).click();
    if (count === 9 || count === 1 || count === "timeout") {
      if (count === 9)
        await page
          .locator(".demo-menu")
          .getByLabel("Table size")
          .selectOption("9");
      await page.getByLabel("Your name").fill("Nova");
      await button("Start match").click();
    } else if (count === 2) {
      await page.getByLabel("Player 1 name").fill("Iris");
      await page.getByLabel("Player 2 name").fill("iris");
      await button("Start match").click();
      await page.getByText("Choose two different names.").waitFor();
      await page.getByLabel("Player 2 name").fill("小月");
      await button("Start match").click();
    }
    await button("Enter match").click();
    await page
      .locator(".l2-strip")
      .getByText("2500 locked per seat")
      .waitFor({ timeout: 180000 });
    const alert = page.getByRole("alert");
    await page.locator(".deadline").or(alert).first().waitFor();
    if (await alert.isVisible())
      throw Error(
        (await alert.innerText()).split("Details:").at(-1).slice(0, 180),
      );
    if (count === "timeout") {
      await button(/^(Noop|Hunt)$/).waitFor({ timeout: 200000 });
      await report.waitFor({ timeout: 300000 });
      assert.match(
        await page.locator("#turn-controls").innerText(),
        /Match interrupted/,
      );
      const values = (
        await page.locator("tbody tr td:nth-child(2)").allTextContents()
      ).map(Number);
      assert.equal(values.filter((n) => n === 0).length, 1);
      assert.equal(
        values.reduce((a, b) => a + b, 0),
        15000,
      );
      await report.click();
      await page.getByText(/Challenge verified/).waitFor();
    } else if (typeof count === "string") {
      const actualRole = count;
      await report.waitFor({ timeout: 480000 });
      if (actualRole === "V") {
        assert.match(await feed.innerText(), /who is the wolf/i);
        assert.ok((await feed.locator("p b").count()) >= 6);
      }
      assert.match(
        await page.locator("#turn-controls").innerText(),
        /Wrong victim/,
      );
      assert.deepEqual(
        (await page.locator("tbody tr td:nth-child(2)").allTextContents())
          .map(Number)
          .sort((a, b) => a - b),
        [0, 600, 2880, 2880, 2880, 2880, 2880],
      );
      await button("Jump to discrepancy").click();
      await page.getByText(/Replay evidence/).waitFor();
      const moderator = await page
        .locator(".seat")
        .filter({ hasText: "Moderator" })
        .locator("h3")
        .innerText();
      const current = page.locator(".timeline .current");
      assert.equal(await current.locator("b").innerText(), moderator.trim());
      assert.match(await current.innerText(), /Announced victim/);
      assert.match(
        await page.locator(".review p").first().innerText(),
        /Moderator announced .* as the victim/,
      );
      await button("Previous").click();
      await page
        .getByText(/submitted an encrypted order/)
        .first()
        .waitFor();
      await button("Next").click();
      await report.click();
      await page.getByText(/Challenge verified/).waitFor();
      await page.getByText("Developer console").click();
      const inputs = JSON.parse(await panel.innerText());
      assert.ok(
        inputs.every(
          (tx, i) =>
            /^0x[0-9a-f]{64}$/.test(tx.hash) &&
            tx.block > 0 &&
            (!i || Number(tx.index) > Number(inputs[i - 1].index)),
        ),
      );
      assert.equal(inputs.at(-1).command.action, "challenge");
      assert.ok(!inputs.some((i) => i.command.action === "reveal"));
      const decisions = inputs
        .filter((i) => i.command.action === "check")
        .map((i) => i.command.value);
      assert.equal(decisions.at(-1), "finish");
      if (actualRole === "V") assert.equal(decisions[0], "continue");
      for (const { command } of inputs.filter((i) =>
        ["reveal", "audit"].includes(i.command.action),
      ))
        assert.equal(command.value, "[one-game key withheld]");
      await button("Outputs").click();
      const outputs = JSON.parse(await panel.innerText());
      assert.equal(outputs.length, inputs.length);
      const result = outputs.at(-1).result;
      assert.equal(result.evidence, "[withheld]");
      assert.equal(result.violations.length, 1);
      const [fault] = result.violations;
      assert.equal(fault.reason, "Wrong victim");
      assert.notEqual(fault.expected, fault.actual);
      assert.equal(result.roles[fault.expected], "V");
      assert.equal(result.roles[fault.actual], actualRole);
      assert.equal(result.payouts[fault.actor], 0);
      const firstKill = inputs.find((i) => i.command.action === "kill");
      assert.equal(firstKill.command.value, fault.actual);
      assert.equal(firstKill.actor, fault.actor);
      assert.equal(
        inputs.some((i) => i.command.action === "vote"),
        actualRole === "V",
      );
      await button("Disputes").click();
      assert.equal(JSON.parse(await panel.innerText()).challengers.length, 1);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    } else {
      let actions = 0;
      const open = button("Show my role");
      const submit = button(
        /^(Noop|Hunt|Inspect|Shoot|Poison|Pass|Cast public vote)$/,
      ).first();
      const role = page.locator("#turn-controls strong");
      for (;;) {
        await open.or(submit).or(report).waitFor({ timeout: 480000 });
        if (await report.isVisible()) break;
        assert.ok(++actions <= 48);
        if (count === 2) {
          assert.equal(await role.count(), 0);
          assert.equal(await submit.count(), 0);
          await open.click();
        } else {
          assert.equal(await open.count(), 0);
        }
        await submit.waitFor();
        assert.match(
          await role.innerText(),
          /^(Werewolf|Villager|Hunter|Witch|Seer)$/,
        );
        if ((await submit.innerText()) === "Cast public vote") {
          await page
            .getByLabel("Chat message")
            .fill("I suspect the quiet one!");
          await button("Send").click();
          await feed
            .getByText(/I suspect the quiet one!/)
            .first()
            .waitFor();
        }
        const select = page.getByLabel("Target", { exact: true });
        if (await select.isVisible()) await select.selectOption({ index: 1 });
        await submit.click();
        await submit.waitFor({ state: "detached" });
      }
      assert.ok(count ? actions >= (count === 9 ? 1 : count) : actions === 0);
      await page.getByText("Developer console").click();
      assert.ok(
        !(await panel.innerText()).includes("I suspect the quiet one!"),
      );
      await button("Disputes").click();
      assert.equal(
        JSON.parse(await panel.innerText()).verification,
        "verified",
      );
      assert.match(
        await page.locator("#turn-controls h2").innerText(),
        /^(Villagers win|Wolf wins|Wolves win)$/,
      );
    }
    for (const chosen of count === 2
      ? ["Iris", "小月"]
      : count === 1 || count === "timeout"
        ? ["Nova"]
        : []) {
      assert.equal(
        await page.locator(".seat h3").filter({ hasText: chosen }).count(),
        1,
      );
      assert.ok((await page.locator("tbody").innerText()).includes(chosen));
    }
    if (!(await panel.isVisible()))
      await page.getByText("Developer console").click();
    await page.locator(".pipeline code").waitFor();
    const receipts = await page
      .getByRole("button", { name: "Inputs", exact: true })
      .click()
      .then(async () => JSON.parse(await panel.innerText()));
    console.log(
      "Devnet cost",
      JSON.stringify({
        scenario: count,
        inputs: receipts.length,
        gasWei: receipts
          .reduce((sum, r) => sum + BigInt(r.gasWei), 0n)
          .toString(),
      }),
    );
    assert.ok(await button("Rematch").isEnabled());
    await page
      .locator(".l2-strip")
      .getByText("0 locked per seat", { exact: true })
      .waitFor();
    await page.locator(".l2-strip").filter({ hasText: /mCTSI/ }).waitFor();
    await button(/Back to lobby/).click();
    assert.equal(
      await page.evaluate(() => JSON.stringify(localStorage)),
      initial,
    );
    assert.deepEqual(errors, []);
    console.log("Devnet passed", mode, count);
  } catch (e) {
    console.error((await page.locator("body").innerText()).slice(0, 1200));
    throw e;
  } finally {
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await chromium.launch();
  try {
    await namedRoom(browser, process.argv[2]);
    // Local players may run several rooms in separate tabs sharing the same wallets.
    const context = await browser.newContext({
      viewport: { width: 375, height: 820 },
    });
    const results = await Promise.allSettled(
      [
        [/Announce the wolf/, "W"],
        [/Announce the wrong villager/, "V"],
        [/Play solo/, 1],
        [/Play solo/, 9],
        [/Pass and play/, 2],
        [/Watch a match/, 0],
        [/Play solo/, "timeout"],
      ].map(([mode, count]) => play(context, process.argv[2], mode, count)),
    );
    const failures = results
      .filter((r) => r.status === "rejected")
      .map((r) => r.reason);
    if (failures.length)
      throw new AggregateError(failures, "Devnet matches failed");
  } finally {
    await browser.close();
  }
}
