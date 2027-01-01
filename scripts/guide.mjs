import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  await page.goto(pathToFileURL("docs/game-flow.html").href);
  await page.emulateMedia({ media: "print" });
  await page.locator("#p1 .card").first().waitFor();
  assert.ok(
    await page.evaluate(() =>
      Array.from(document.links).every(
        (link) => !link.hash || document.querySelector(link.hash),
      ),
    ),
  );
  const overflow = await page
    .locator(".card,header,footer")
    .evaluateAll((items) =>
      items
        .filter(
          (el) =>
            el.scrollHeight > el.clientHeight + 1 ||
            el.scrollWidth > el.clientWidth + 1,
        )
        .map((el) => el.innerText.slice(0, 60)),
    );
  assert.deepEqual(overflow, []);
  await page.pdf({
    path: "docs/game-flow.pdf",
    preferCSSPageSize: true,
    printBackground: true,
    outline: true,
    tagged: true,
  });
} finally {
  await browser.close();
}
