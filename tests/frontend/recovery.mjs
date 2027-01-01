import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { url, address } from "./table.mjs";
export async function crashRecovery(browser) {
  const room = "crash-check";
  const commands = JSON.parse(
    execFileSync(
      "python3",
      [
        "-m",
        "tests.backend.transcript",
        room,
        ...Array.from({ length: 6 }, (_, i) => address(i)),
      ],
      { encoding: "utf8" },
    ),
  );
  const context = await browser.newContext();
  const seen = new Set();
  const inspect = async () =>
    await (
      await context.request.post(url + "/inspect", { data: { game: room } })
    ).json();
  try {
    for (const [actor, command] of commands) {
      const answer = await context.request.post(url + "/play", {
        data: { actor, command },
      });
      assert.ok(answer.ok(), await answer.text());
      const before = await inspect();
      if (seen.has(before.phase)) continue;
      seen.add(before.phase);
      const link = url + "/?room=" + room + "&watch=1";
      // Terminate only this disposable browser. CDP Page.crash can hang when
      // Chromium's crash reporter is disabled in a headless environment.
      const disposable = await chromium.launchServer();
      try {
        const client = await chromium.connect(disposable.wsEndpoint());
        const page = await client.newPage();
        await page.goto(link);
        await page
          .locator(".phase." + before.phase)
          .waitFor({ timeout: 10000 });
      } finally {
        await disposable.kill();
      }
      const restored = await context.newPage();
      await restored.goto(link);
      await restored
        .locator(".phase." + before.phase)
        .waitFor({ timeout: 10000 });
      if (before.phase === "vote" || before.phase === "lobby") {
        await context.setOffline(true);
        await restored.locator(".lost-link").waitFor({ timeout: 5000 });
        await context.setOffline(false);
        await restored
          .locator(".lost-link")
          .waitFor({ state: "detached", timeout: 5000 });
      }
      await restored.close();
      assert.deepEqual((await inspect()).history, before.history);
    }
    assert.deepEqual(
      [...seen],
      [
        "lobby",
        "draw",
        "deal",
        "confirm",
        "night",
        "resolve",
        "check",
        "vote",
        "audit",
        "closed",
      ],
    );
    console.log(
      "Browser crash and spectator recovery in ten phases, offline lobby and voting passed",
    );
  } finally {
    await context.close();
  }
}
