import { packTable } from "./pack-table.mjs";
import { chromium } from "playwright";
import { url } from "./table.mjs";
import { match } from "./classic.mjs";
import { independentSeats } from "./independent.mjs";
import { crashRecovery } from "./recovery.mjs";
const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  await packTable(browser, url);
  await crashRecovery(browser);
  for (const scenario of ["village", "dishonest", "wolf", "deadlock"])
    await match(browser, scenario);
  await independentSeats(browser);
} finally {
  await browser.close();
}
