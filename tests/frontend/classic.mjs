import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { url, address } from "./table.mjs";
async function chat(browser, page, room) {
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

// Each newPage owns its own cookies, key storage and WebSocket connection.
export async function match(browser, scenario) {
  const page = await browser.newPage();
  const room = scenario + "-" + Date.now();
  let moderator;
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
  const checkVictory = async (i) => {
    await seat(moderator);
    // Allow the moderator's 15-second last words window before auto-check.
    const until = performance.now() + 24000;
    while ((await inspect()).phase === "check" && performance.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 200));
    const game = await inspect();
    assert.equal(game.victim, address(i));
    assert.equal(game.history.at(-1).action, "check");
    assert.equal(game.history.at(-1).actor, address(moderator));
    assert.ok(!game.history.some((e) => e.action === "reveal"));
    if (game.phase === "closed") return;
    assert.equal(game.result.roles, undefined);
    assert.equal(game.revealed, undefined);
    assert.equal(
      await page
        .locator(".seat.fallen")
        .filter({ hasText: /Villager|Werewolf/ })
        .count(),
      0,
    );
  };
  async function checkLayout(screen) {
    for (const [width, height] of [
      [390, 844],
      [1280, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        screen + " overflows at " + width,
      );
      if (process.env.MOONFALL_SCREENSHOTS)
        await page.screenshot({
          path:
            process.env.MOONFALL_SCREENSHOTS +
            "/" +
            screen +
            "-" +
            width +
            ".png",
          fullPage: true,
        });
    }
  }
  async function chooseSeat(index) {
    const seat = page.locator(".seats article").nth(index).locator(".choose");
    await seat.click();
    assert.equal(await seat.getAttribute("aria-pressed"), "true");
    assert.equal(await page.getByLabel("Target").inputValue(), address(index));
  }
  const ballot = async (alive, targets) => {
    for (const [index, i] of alive.entries()) {
      await seat(i);
      await page.getByLabel("Target").waitFor();
      assert.equal(await page.getByLabel("Target").inputValue(), "");
      if (index === 0) {
        const before = await inspect();
        assert.equal(
          await page.locator(".choose").count(),
          before.candidates.length,
        );
        await chooseSeat(targets[index]);
        assert.deepEqual((await inspect()).votes, before.votes);
      } else await select(targets[index]);
      if (index === 1 && scenario === "village") await checkLayout("voting");
      await click("Cast public vote");
      const state = await inspect();
      assert.equal(state.history.at(-1).action, "vote");
      assert.equal(state.history.at(-1).value, address(targets[index]));
      if (index < alive.length - 1) {
        const count = Object.values(state.votes).filter(
          (v) => v === address(targets[index]),
        ).length;
        await page
          .locator(".seats article")
          .nth(targets[index])
          .getByText(count + (count === 1 ? " vote" : " votes"), {
            exact: true,
          })
          .waitFor();
        assert.equal(state.votes[address(i)], address(targets[index]));
        await page
          .locator(".seats article")
          .nth(i)
          .getByText(/Voted for/)
          .waitFor();
      }
    }
  };
  const night = async (alive, wolf, target, announced = target) => {
    for (const i of alive) {
      await seat(i);
      if (i === wolf) {
        await chooseSeat(target);
        assert.equal(await page.locator(".ballot").count(), 0);
        await click("Hunt");
      } else await click("Noop");
      if (scenario === "village" && i === alive[0]) {
        await page.waitForFunction(
          () =>
            document.querySelector(".deadline")?.className.trim() ===
              "deadline" && !document.title.includes("Your turn"),
        );
      }
    }
    // Simulate a modified client at the transport boundary. The real UI
    // must always choose the legitimate victim and offer no target override.
    await page.route(
      "**/play",
      async (route) => {
        const body = route.request().postDataJSON();
        assert.equal(body.command.action, "kill");
        assert.equal(body.command.value, address(target));
        // A winning night can immediately close the table. Check the active
        // moderator UI while this request still holds the resolution open.
        await page
          .getByRole("region", { name: "Moderator dashboard" })
          .waitFor();
        assert.equal(await page.getByLabel("Target").count(), 0);
        if (announced === target) return route.continue();
        body.command.value = address(announced);
        await route.continue({ postData: JSON.stringify(body) });
      },
      { times: 1 },
    );
    await automatic(moderator, "kill");
    assert.equal((await inspect()).victim, address(announced));
    await checkVictory(announced);
  };
  try {
    await page.goto(url);
    const credit = page.getByRole("link", { name: "Powered by Cartesi" });
    await credit.waitFor();
    assert.equal(await credit.getAttribute("href"), "https://cartesi.io/");
    const initial = (await inspect("")).balances;
    if (scenario === "village") {
      await checkLayout("lobby");
      await page.getByRole("button", { name: "How to play" }).click();
      const guide = page.getByRole("dialog");
      await guide.waitFor();
      await guide.getByRole("button", { name: "Pack rules" }).click();
      await guide.getByRole("table").waitFor();
      await guide.getByText(/first valid wolf order/).waitFor();
      await page.setViewportSize({ width: 360, height: 760 });
      assert.ok(
        await guide.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await page.setViewportSize({ width: 1280, height: 820 });
      await guide.getByRole("button", { name: "Role practice" }).click();
      await guide.locator(".answer").first().click();
      await guide.getByText(/Try again/).waitFor();
      for (const index of [1, 2, 0, 1, 0, 2]) {
        await guide.locator(".answer").nth(index).click();
        if (await guide.getByText("Next role").count())
          await guide.getByText("Next role").click();
      }
      await guide.getByText(/All six complete/).waitFor();
      await guide.locator(".language").click();
      await guide.getByText(/全部完成/).waitFor();
      await guide.getByRole("button", { name: "九人局", exact: true }).click();
      await guide.getByText(/屠邊制/).waitFor();
      assert.ok(
        await guide.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await page.keyboard.press("Escape");
      await page.reload();
      await page.getByRole("heading", { name: "找出狼人。" }).waitFor();
      await page.locator(".language-bar > .language").click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page.getByLabel("Table size").selectOption("9");
      await page.getByLabel("Seat deposit").selectOption("1");
      await page.getByLabel("Gas price").fill("0.1");
      await page.getByText("Each seat · 3000 test CTSI").waitFor();
      await page
        .getByText(
          /fallen teammates\) 120, losing village -330, losing wolf -1230/,
        )
        .waitFor();
      await page.getByLabel("Table size").selectOption("6");
      await page.getByText("No deposit required").waitFor();
    }
    await page.getByPlaceholder("pine-hollow").fill(room);
    await page.getByLabel("Seat deposit").selectOption("1");
    await page.getByLabel("Gas price").fill("0.666");
    await page.getByText("Each seat · 5000 test CTSI").waitFor();
    await page.getByLabel("Gas price").fill("0.333");
    await page.getByText("Each seat · 2500 test CTSI").waitFor();
    await page.getByRole("button", { name: "Create room" }).click();
    await page.getByText("1/6 ready", { exact: true }).waitFor();
    const all = [0, 1, 2, 3, 4, 5];
    for (const i of all.slice(1)) {
      await seat(i);
      await page.getByRole("button", { name: "Join room" }).click();
      await page.getByText(i + 1 + "/6 ready", { exact: true }).waitFor();
    }
    assert.deepEqual((await inspect("")).balances, initial);
    assert(!(await inspect("")).games.some((g) => g.id === room));
    await seat(0);
    await click("Start registration");
    await page.getByText("1/6 seated", { exact: true }).waitFor();
    for (const i of all.slice(1)) {
      await seat(i);
      await click("Register seat");
      if (i < 5)
        await page.getByText(i + 1 + "/6 seated", { exact: true }).waitFor();
    }
    await page.getByText("Draw the moderator").waitFor();
    await page.waitForFunction(() =>
      document.querySelectorAll(".seats h3")[5]?.textContent.includes("✓"),
    );
    if (scenario === "village") {
      await chat(browser, page, room);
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
    for (const i of all.slice(0, 5)) await automatic(i, "draw");
    const drawn = await inspect();
    moderator = all.find((i) => address(i) === drawn.moderator);
    assert.notEqual(moderator, undefined);
    const players = all.filter((i) => i !== moderator);
    if (moderator !== 4) await automatic(moderator, "deal");
    await page.getByText("Check your role").waitFor();
    if (scenario === "village") {
      await page.getByText("Join chat", { exact: true }).click();
      await page.getByText("Listen to village", { exact: true }).click();
      await page.getByText("Stop listening", { exact: true }).waitFor();
      assert.equal(await page.getByLabel("Chat message").count(), 0);
      assert.equal(
        await page.getByText("Join voice", { exact: true }).count(),
        0,
      );
      await page.getByText("Leave chat", { exact: true }).click();
    }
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
      .getByText("Potential penalty · 2500 test CTSI", { exact: false })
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
    assert.equal(
      await page.getByText("Reveal chronological actions").count(),
      0,
    );
    const alive = players.filter((i) => i !== killed);
    const deadlock = scenario === "deadlock";
    let expectedWinner = scenario;
    if (deadlock) {
      for (let i = 0; i < 4; i++) {
        await ballot(alive, [wolf, b, wolf, b]);
        const runoff = await inspect();
        assert.equal(runoff.phase, i === 3 ? "check" : "vote");
        assert.equal(runoff.revotes, Math.min(i + 1, 3));
        assert.deepEqual(runoff.votes, {});
        if (i < 3) {
          await page.getByText("Revote " + (i + 1), { exact: true }).waitFor();
          assert.deepEqual(
            runoff.candidates.sort(),
            [address(wolf), address(b)].sort(),
          );
        }
      }
      const drawn = await inspect();
      const selected = all.find((i) => address(i) === drawn.victim);
      assert.ok([wolf, b].includes(selected));
      assert.equal(drawn.tiebreak.selected, drawn.victim);
      await page
        .getByText(/Tie-break draw/)
        .first()
        .waitFor();
      await checkVictory(selected);
      expectedWinner = selected === wolf ? "village" : "wolf";
      if (selected !== wolf) await night([wolf, c, d], wolf, c);
    } else if (scenario === "wolf") {
      const turn = (await inspect()).turn;
      await ballot(alive, [wolf, b, wolf, b]);
      const tied = await inspect();
      assert.equal(tied.turn, turn + 1);
      assert.equal(tied.phase, "vote");
      assert.deepEqual(tied.votes, {});
      assert.deepEqual(
        tied.candidates.sort(),
        [address(wolf), address(b)].sort(),
      );
      await ballot(alive, [b, b, b, wolf]);
      await checkVictory(b);
      await night([wolf, c, d], wolf, c);
    } else {
      await ballot(
        alive,
        alive.map(() => wolf),
      );
      await checkVictory(wolf);
    }
    await seat(moderator);
    await page.getByText("Match archive", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Run verification" }).count(),
      0,
    );
    if (scenario === "village") {
      await page.getByText("Verify independently", { exact: true }).click();
      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download transcript" }).click();
      const file = await downloading;
      const path = (await file.path()) + ".json";
      await file.saveAs(path);
      assert.match(
        execFileSync(
          "python3",
          ["-m", "infrastructure.cartesi.verify_match", path],
          { encoding: "utf8" },
        ),
        /Replay and payouts agree/,
      );
    }
    if (cheated) {
      await page.getByText("Walk through the audit").click();
      await page.getByText("Continue walkthrough").click();
      await page.getByText(/Compare the two highlighted/).waitFor();
      await page.getByText("Share result and replay").click();
      const replay = new URL(await page.getByLabel("Replay link").inputValue());
      assert.deepEqual(
        [...replay.searchParams.keys()],
        ["room", "watch", "event"],
      );
      assert.equal(replay.searchParams.get("room"), room);
      const spectator = await browser.newPage();
      try {
        await spectator.goto(replay.href);
        await spectator.getByText(/Replay evidence/).waitFor({ timeout: 8000 });
        assert.equal(
          await spectator.getByLabel("Replay position").inputValue(),
          replay.searchParams.get("event"),
        );
        assert.equal(
          await spectator
            .getByRole("button", { name: "Challenge", exact: true })
            .count(),
          0,
        );
      } finally {
        await spectator.close();
      }
      await page.getByText("Share result and replay").click();
      await page.getByText("Walk through the audit").click();
    }
    await page.getByText("Reveal chronological actions").click();
    await page
      .getByRole("button", { name: /Hunt ·/ })
      .first()
      .waitFor();
    await page.getByText("Reveal chronological actions").click();
    if (cheated) await page.getByText("Inspect the conflicting turn").click();
    const { result } = await inspect();
    assert.equal(result.status, cheated ? "invalid" : "verified");
    assert.equal(result.winner, cheated ? "" : expectedWinner);
    assert.equal(result.payouts[address(moderator)], cheated ? 0 : 2800);
    assert.equal(result.payouts.deployer, 600);
    assert.equal(
      result.payouts[address(wolf)],
      cheated ? 2880 : expectedWinner === "wolf" ? 2800 : 400,
    );
    assert.equal(
      result.payouts[address(killed)],
      cheated ? 2880 : expectedWinner === "wolf" ? 2200 : 2800,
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
    const afterRelease = await inspect("");
    assert(!afterRelease.games.some((g) => g.id === room));
    assert.deepEqual(Object.keys(await inspect()).sort(), [
      "id",
      "now",
      "settled",
    ]);
    assert.equal(
      await page.evaluate(
        (id) =>
          Object.keys(localStorage).some((key) => key.split("/")[2] === id),
        room,
      ),
      false,
    );
    const settled = afterRelease.balances;
    for (const i of all) {
      const p = address(i);
      assert.equal(
        settled[p],
        (initial[p] ?? 100000) - 2500 + result.payouts[p],
      );
    }
    assert.equal(settled.deployer ?? 0, (initial.deployer ?? 0) + 600);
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
