import { chromium } from "playwright";
import assert from "node:assert/strict";

const url = "http://127.0.0.1:5173";
const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const address = (i) => "0x" + String(i + 1).padStart(40, "0");

async function chat(page, room) {
  const peer = await browser.newPage();
  try {
    peer.setDefaultTimeout(5000);
    const audio = new Promise((resolve) =>
      peer.on("websocket", (ws) =>
        ws.on("framereceived", ({ payload }) => {
          if (Buffer.isBuffer(payload) && payload.length === 1044) resolve();
        }),
      ),
    );
    await peer.goto(url);
    await peer.getByLabel("Demo seat").selectOption({ index: 1 });
    await peer.getByRole("button", { name: new RegExp(room) }).click();
    for (const client of [page, peer]) {
      await client.getByText("Join chat", { exact: true }).click();
      await client.getByText("Join voice", { exact: true }).click();
      await client.getByText("Leave voice · Mic on").waitFor();
    }
    await page.getByLabel("Chat message").fill("Ready for night?");
    await page.getByText("Send", { exact: true }).click();
    await peer.getByText("Ready for night?").waitFor();
    await Promise.race([
      audio,
      new Promise((_, reject) => {
        setTimeout(
          () => reject(Error("No voice frames received")),
          5000,
        ).unref();
      }),
    ]);
    await page.getByText("Leave chat", { exact: true }).click();
  } finally {
    await peer.close();
  }
}

async function match(scenario) {
  const page = await browser.newPage();
  const room = scenario + "-" + Date.now();
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message));
  const seat = (i) => page.getByLabel("Demo seat").selectOption({ index: i });
  async function click(label) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === url + "/play"),
      page.getByRole("button", { name: label }).click(),
    ]);
    assert.equal(response.status(), 200, await response.text());
    await page.waitForFunction(() => !document.querySelector("aside"));
  }
  const select = (i) => page.getByLabel("Target").selectOption(address(i));
  async function inspect(game = room) {
    const response = await page.request.post(url + "/inspect", {
      data: { game },
    });
    assert(response.ok());
    return response.json();
  }
  const reveal = async (i) => {
    await seat(i);
    await click("Reveal role");
  };
  const ballot = async (alive, targets) => {
    for (const [index, i] of alive.entries()) {
      await seat(i);
      await select(targets[index]);
      await click("Seal vote");
      assert.deepEqual((await inspect()).votes, {});
    }
    for (const i of alive) {
      await seat(i);
      await click("Open vote");
    }
  };
  const night = async (alive, wolf, target, announced = target) => {
    for (const i of alive) {
      await seat(i);
      if (i === wolf) {
        await select(target);
        await click("Hunt");
      } else await click("Sleep");
      if (scenario === "village" && i === alive[0]) {
        await page.waitForFunction(
          () =>
            document.querySelector(".deadline")?.className.trim() ===
              "deadline" && !document.title.includes("Your turn"),
        );
      }
    }
    await seat(0);
    await page.waitForFunction(
      (expected) =>
        document.querySelector('[aria-label="Target"]')?.value === expected,
      address(target),
    );
    if (announced !== target) await select(announced);
    await click("Announce victim");
    assert.equal((await inspect()).victim, address(announced));
    await reveal(announced);
  };
  try {
    await page.goto(url);
    const initial = (await inspect("")).balances;
    await page.getByPlaceholder("pine-hollow").fill(room);
    await page.getByLabel("Seat deposit").selectOption("1");
    await page.getByLabel("Gas price").fill("0.666");
    await page.getByText("Moderator bond · 25000 test CTSI").waitFor();
    await page.getByLabel("Gas price").fill("0.333");
    await page.getByText("Moderator bond · 12500 test CTSI").waitFor();
    await click("Create room");
    const players = [1, 2, 3, 4, 5];
    for (const i of players) {
      await seat(i);
      await click("Join room");
    }
    await page.getByText("Deal the roles").waitFor();
    if (scenario === "village") {
      await chat(page, room);
      await page.getByText("Back up or restore this seat").click();
      const password = page.getByLabel(/Backup passphrase/);
      await password.fill("test backup password");
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByText("Download encrypted key").click(),
      ]);
      const path = await file.path();
      const key = await page.evaluate(() => {
        const id = Object.keys(localStorage).find(
          (s) =>
            s.startsWith("moonfall/") &&
            s.includes("/" + ("0x" + "6".padStart(40, "0")) + "/"),
        );
        if (!id) throw Error("Missing seat key");
        localStorage.removeItem(id);
        return id;
      });
      await password.fill("incorrect password");
      const restore = page.getByLabel("Restore encrypted key");
      await restore.setInputFiles(path);
      await page.getByText(/Could not unlock/).waitFor();
      assert.equal(
        await page.evaluate((id) => localStorage.getItem(id), key),
        null,
      );
      await password.fill("test backup password");
      await restore.setInputFiles(path);
      await page.getByText("Game key restored.").waitFor();
      await page.getByText("Back up or restore this seat").click();
      assert(!JSON.stringify(await inspect()).includes("Ready for night?"));
    }
    async function automatic(i, action) {
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url() === url + "/play" &&
            r.request().postDataJSON().command.action === action,
        ),
        seat(i),
      ]);
      assert.equal(response.status(), 200, await response.text());
      await page.waitForFunction(() => !document.querySelector("aside"));
    }
    await automatic(0, "deal");
    await page.getByText("Check your role").waitFor();
    const wolves = [];
    for (const i of players) {
      await automatic(i, "confirm");
      await page
        .getByRole("heading", { name: /^(Werewolf|Villager)$/ })
        .waitFor();
      if (await page.getByText("Werewolf", { exact: true }).count())
        wolves.push(i);
    }
    const setup = await inspect();
    assert.equal(setup.phase, "night");
    assert.equal(setup.history.filter((e) => e.action === "deal").length, 1);
    assert.deepEqual(setup.confirmed, players.map(address));
    assert.equal(wolves.length, 1);
    const [wolf] = wolves;
    const [a, b, c, d] = players.filter((i) => i !== wolf);
    await page
      .getByText("Potential penalty · 625 test CTSI", { exact: false })
      .waitFor();
    assert.match(
      await page.locator(".deadline").innerText(),
      /Round · (10:00|9:\d\d)/,
    );
    if (scenario === "village") {
      // Advance only this browser's view of the server clock.
      let remaining = 55;
      const clock = async (route) => {
        const response = await route.fetch();
        const data = await response.json();
        if (!route.request().postDataJSON().game)
          data.now = setup.deadline - remaining;
        await route.fulfill({ response, json: data });
      };
      await page.route("**/inspect", clock);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.locator(".deadline.warning").waitFor();
      remaining = 25;
      const animation = () =>
        page
          .locator(".deadline")
          .evaluate((el) => getComputedStyle(el).animationName);
      await page.locator(".deadline.urgent").waitFor();
      assert.equal(await animation(), "deadline-pulse");
      remaining = 8;
      await page.locator(".deadline.critical").waitFor();
      assert.match(await page.title(), /^Your turn/);
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await animation(), "none");
      assert.match(
        await page.locator(".timer-label").innerText(),
        /Final seconds/i,
      );
      await page.getByRole("button", { name: /All rooms/ }).click();
      await page.locator(".room.critical").filter({ hasText: room }).click();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator(".deadline.critical .turn-link").click();
      await page.waitForFunction(() => {
        const timer = document
          .querySelector(".deadline")
          .getBoundingClientRect();
        const controls = document
          .querySelector("#turn-controls")
          .getBoundingClientRect();
        return (
          timer.top >= 0 &&
          timer.right <= innerWidth &&
          controls.top >= timer.bottom &&
          controls.top < innerHeight
        );
      });
      await page.setViewportSize({ width: 1280, height: 720 });
      remaining = 0;
      await page.getByText("Time up", { exact: true }).waitFor();
      await page.unroute("**/inspect", clock);
      await page.locator(".deadline.active").waitFor();
    }
    const cheated = scenario === "dishonest";
    const killed = cheated ? b : a;
    await night(players, wolf, a, killed);
    const alive = players.filter((i) => i !== killed);
    if (scenario === "wolf") {
      const turn = (await inspect()).turn;
      await ballot(alive, [wolf, b, wolf, b]);
      const tied = await inspect();
      assert.equal(tied.turn, turn + 2);
      assert.equal(tied.phase, "vote");
      assert.deepEqual(tied.votes, {});
      assert.deepEqual(
        tied.candidates.sort(),
        [address(wolf), address(b)].sort(),
      );
      await ballot(alive, [b, b, b, wolf]);
      await reveal(b);
      await night([wolf, c, d], wolf, c);
    } else {
      await ballot(
        alive,
        alive.map(() => wolf),
      );
      await reveal(wolf);
    }
    await seat(0);
    await click("Run verification");
    const { result } = await inspect();
    assert.equal(result.status, cheated ? "invalid" : "verified");
    assert.equal(result.winner, cheated ? "" : scenario);
    assert.equal(result.payouts[address(0)], cheated ? 0 : 12800);
    assert.equal(result.payouts.deployer, cheated ? undefined : 100);
    assert.equal(
      result.payouts[address(wolf)],
      cheated ? 5000 : scenario === "wolf" ? 4600 : 0,
    );
    assert.equal(
      result.payouts[address(killed)],
      cheated ? 5000 : scenario === "wolf" ? 1875 : 3025,
    );
    if (cheated) {
      await page.getByText(/Wrong victim/).waitFor();
      assert.equal(result.violations[0].expected, address(a));
      assert.equal(result.violations[0].actual, address(b));
    }
    // Both a fallen player and the wolf can question the result once.
    for (const i of [killed, wolf]) {
      await seat(i);
      await click("Challenge");
      await page
        .getByRole("button", { name: /Challenge ·/ })
        .waitFor({ state: "detached" });
    }
    const challenged = await inspect();
    assert.deepEqual(challenged.challenges, [address(killed), address(wolf)]);
    assert.deepEqual(challenged.result, result);
    await click("Release test credits");
    await page.getByText("Practice credits released").waitFor();
    const settled = (await inspect("")).balances;
    for (const i of [0, ...players]) {
      const p = address(i);
      assert.equal(
        settled[p],
        (initial[p] ?? 100000) - (i ? 2500 : 12500) + result.payouts[p],
      );
    }
    assert.equal(
      settled.deployer ?? 0,
      (initial.deployer ?? 0) + (cheated ? 0 : 100),
    );
    const duplicate = await page.request.post(url + "/play", {
      data: { actor: address(wolf), command: { game: room, action: "settle" } },
    });
    assert.equal(duplicate.status(), 400);
    assert.deepEqual((await inspect("")).balances, settled);
    assert.deepEqual(errors, []);
    console.log(scenario, "· replay, challenges and settlement passed");
  } catch (error) {
    console.error(scenario, await page.locator("body").innerText());
    throw error;
  } finally {
    await page.close();
  }
}
try {
  for (const scenario of ["village", "dishonest", "wolf"])
    await match(scenario);
} finally {
  await browser.close();
}
