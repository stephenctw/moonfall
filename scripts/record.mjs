// Capture the real practice UI with disposable test keys. No wallet or live network.
import { chromium } from "playwright";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "moonfall-film-"));
const size = { width: 1280, height: 720 };
const url = "http://127.0.0.1:" + process.env.MOONFALL_TEST_PORT;
const browser = await chromium.launch();
const destination = resolve(".moonfall", "moonfall-replay.webm");
mkdirSync(".moonfall", { recursive: true });
try {
  const context = await browser.newContext({
    viewport: size,
    recordVideo: { dir, size },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const pause = (ms) => page.waitForTimeout(ms);
  async function scene(element, title, body, duration = 4200) {
    await element.waitFor();
    await element.evaluate(
      (el, { title, body }) => {
        window.scrollTo(
          0,
          Math.max(0, el.getBoundingClientRect().top + scrollY - 48),
        );
        const caption =
          document.getElementById("film") ??
          document.body.appendChild(document.createElement("div"));
        caption.id = "film";
        caption.style.cssText =
          "position:fixed;bottom:0;left:0;right:0;z-index:10000;background:#0a111fee;border-top:2px solid #eac17c;padding:20px 64px 26px;color:#fff7e6;font:24px/1.35 system-ui;pointer-events:none";
        const tag = document.createElement("div");
        tag.style.cssText =
          "color:#ffce83;font:600 15px/1.7 system-ui;letter-spacing:2px;margin-bottom:5px";
        tag.textContent = "MOONFALL    /    " + title + "    ·    PRACTICE";
        caption.replaceChildren(tag, document.createTextNode(body));
      },
      { title, body },
    );
    await pause(duration);
  }
  const game = await (
    await page.request.post(url + "/inspect", { data: { game: "moonrise" } })
  ).json();
  assert.equal(game.result.status, "invalid");
  assert.equal(game.result.payouts[game.moderator], 0);
  await page.goto(url);
  await scene(
    page.locator("header"),
    "01",
    "What if the moderator lies about the wolf’s target?",
    3200,
  );
  await page.goto(url + "/?room=moonrise&watch=1");
  await scene(
    page.locator(".reveal"),
    "02",
    "The game ends. Roles and night orders can now be checked.",
    3300,
  );
  const history = page.locator("#match-history");
  await page
    .getByRole("button", { name: "Inspect the conflicting turn" })
    .click();
  await history.getByText(/Replay evidence/).waitFor();
  await scene(
    history,
    "03",
    "The wolf chose Seat 3. The moderator announced Seat 4.",
    4800,
  );
  await scene(
    page.getByRole("heading", { name: "How replay caught the moderator" }),
    "04",
    "Compare the original order with the announcement. They disagree.",
  );
  await page.getByText("Verify independently", { exact: true }).click();
  await page.getByRole("button", { name: "Run local replay" }).click();
  const verification = page.getByText(/Local replay and payouts agree/);
  await verification.waitFor();
  await scene(
    page.getByText("Verify independently", { exact: true }),
    "05",
    "Python replays the transcript locally and confirms the violation.",
  );
  await scene(
    page.getByRole("heading", { name: "Settlement", exact: true }),
    "06",
    "The moderator loses 2,500 test CTSI. The other five seats each get 2,880.",
    4800,
  );
  await page.goto(url);
  await scene(
    page.locator("header"),
    "07",
    "Moonfall  ·  Powered by Cartesi",
    2800,
  );
  const video = page.video();
  await context.close();
  await video.saveAs(destination);
  console.log("Saved", destination);
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
