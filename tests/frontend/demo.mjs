import assert from "node:assert/strict";
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";

export async function demo(browser, url, standalone = false) {
  const page = await browser.newPage({ viewport: { width: 375, height: 820 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (standalone) {
    page.on("request", (r) => {
      if (r.method() !== "GET" || !r.url().startsWith(url))
        errors.push(r.url());
    });
    page.on("websocket", (ws) => errors.push(ws.url()));
  }
  const button = (name) => page.getByRole("button", { name });
  const report = button("Challenge result");
  try {
    await page.goto(url);
    const initial = await page.evaluate(() => JSON.stringify(localStorage));
    const panel = page.locator(".inspector pre");
    for (const [scenario, actualRole] of [
      [/Announce the wolf/, "W"],
      [/Announce the wrong villager/, "V"],
    ]) {
      await button(scenario).click();
      await report.waitFor();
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
      assert.equal(inputs.at(-1).command.action, "challenge");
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
      if (actualRole === "W") {
        await button(/Back to lobby/).click();
      }
    }
    await button("Rematch").click();
    await page
      .getByText(/Drawing the moderator/)
      .first()
      .waitFor();
    await button(/Back to lobby/).click();
    for (const [mode, count] of [
      [/Play solo/, 1],
      [/Pass and play/, 2],
      [/Watch a match/, 0],
    ]) {
      await button(mode).click();
      let actions = 0;
      const open = button("Show my role");
      const submit = button(/^(Sleep|Hunt|Cast public vote)$/);
      const role = page.locator("#turn-controls strong");
      for (;;) {
        await open.or(submit).or(report).waitFor();
        if (await report.isVisible()) break;
        assert.ok(++actions <= 24);
        if (count === 2) {
          assert.equal(await role.count(), 0);
          assert.equal(await submit.count(), 0);
          await open.click();
        } else {
          assert.equal(await open.count(), 0);
        }
        await submit.waitFor();
        assert.match(await role.innerText(), /^(Werewolf|Villager)$/);
        const select = page.getByLabel("Target", { exact: true });
        if (await select.isVisible()) await select.selectOption({ index: 1 });
        await submit.click();
        await submit.waitFor({ state: "detached" });
      }
      assert.ok(count ? actions >= count : actions === 0);
      await page.getByText("Developer console").click();
      await button("Disputes").click();
      assert.equal(
        JSON.parse(await panel.innerText()).verification,
        "verified",
      );
      assert.match(
        await page.locator("#turn-controls h2").innerText(),
        /^(Villagers win|Wolf wins)$/,
      );
      await button(/Back to lobby/).click();
    }
    assert.equal(
      await page.evaluate(() => JSON.stringify(localStorage)),
      initial,
    );
    assert.deepEqual(errors, []);
    console.log(
      "Free demo · dishonest moderator, replay, challenge, solo, pass and play, spectator passed",
    );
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
    await demo(browser, process.argv[2], true);
  } finally {
    await browser.close();
  }
}
