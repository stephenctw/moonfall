import assert from "node:assert/strict";
import { url, address } from "./table.mjs";
export async function independentSeats(browser) {
  const pages = [];
  const room = "friends-" + Date.now();
  const writes = [];
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  try {
    for (let i = 0; i < 6; i++) {
      const p = await browser.newPage();
      pages.push(p);
      p.setDefaultTimeout(10000);
      p.on("request", (r) => {
        if (r.url() === url + "/play") writes.push(r.postDataJSON());
      });
      await p.goto(url);
      await p.getByLabel("Demo seat").selectOption({ index: i });
      if (i === 0) {
        await p.getByLabel("Display name").fill("Former host");
        await p.getByPlaceholder("pine-hollow").fill(room);
        await button(p, "Create room").click();
      } else {
        await p.locator(".room").filter({ hasText: room }).click();
        await p.getByLabel("Display name").fill("Guest " + i);
        await button(p, "Join room").click();
      }
      await p.getByText(i + 1 + "/6 ready", { exact: true }).waitFor();
    }
    const [leader, successor, ...others] = pages;
    await button(leader, "Start registration").waitFor();
    for (const p of [successor, ...others]) {
      await p.getByText("6/6 ready", { exact: true }).waitFor();
      assert.equal(await button(p, "Start registration").count(), 0);
    }
    await leader.close();
    await successor.getByText("5/6 ready", { exact: true }).waitFor();
    assert.equal(await button(successor, "Start registration").count(), 0);

    const replacement = await browser.newPage();
    pages.push(replacement);
    replacement.setDefaultTimeout(10000);
    await replacement.goto(url);
    await replacement.getByLabel("Demo seat").selectOption({ index: 0 });
    await replacement.locator(".room").filter({ hasText: room }).click();
    await replacement.getByLabel("Display name").fill("guest 1");
    await button(replacement, "Join room").click();
    await replacement.getByText(/name is already taken/).waitFor();
    await replacement.getByLabel("Display name").fill("小月");
    await button(replacement, "Join room").click();
    await button(successor, "Start registration").waitFor();
    assert.deepEqual(writes, []);
    await button(successor, "Start registration").click();
    await successor.getByText("1/6 seated", { exact: true }).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].actor, address(1));
    assert.equal(writes[0].command.action, "create");
    await Promise.all(
      [...others, replacement].map((p) => button(p, "Register seat").click()),
    );
    await Promise.all(
      [...others, replacement, successor].map((p) =>
        p.getByText("Night falls", { exact: true }).waitFor({ timeout: 40000 }),
      ),
    );
    const state = await (
      await successor.request.post(url + "/inspect", { data: { game: room } })
    ).json();
    for (const p of [successor, ...others, replacement]) {
      const roster = await p.locator(".seat h3").allTextContents();
      assert.ok(roster.some((n) => n.includes("小月")));
      assert.ok(roster.some((n) => n.includes("Guest 1")));
      assert.ok(!roster.some((n) => n.includes("Former host")));
    }
    assert.ok(!JSON.stringify(writes).includes("小月"));
    assert.equal(state.phase, "night");
    assert.equal(new Set(Object.values(state.keys)).size, 6);
    assert.equal(new Set(state.confirmed).size, 5);
    for (const [action, n] of Object.entries({
      // The guest normalizes create to the first join.
      join: 6,
      draw: 6,
      deal: 1,
      confirm: 5,
    }))
      assert.equal(
        state.history.filter((e) => e.action === action).length,
        n,
        action,
      );
    const seats = [replacement, successor, ...others];
    const moderator = seats.findIndex((_, i) => address(i) === state.moderator);
    const living = seats.map((_, i) => i).filter((i) => i !== moderator);
    const wolves = [];
    for (const i of living) {
      const role = await seats[i]
        .getByRole("heading", { name: /^(Werewolf|Villager)$/ })
        .innerText();
      if (role === "Werewolf") wolves.push(i);
    }
    assert.equal(wolves.length, 1);
    const [wolf] = wolves;
    const victim = living.find((i) => i !== wolf);
    await Promise.all(
      living.map(async (i) => {
        if (i === wolf)
          await seats[i].getByLabel("Target").selectOption(address(victim));
        await button(seats[i], i === wolf ? "Hunt" : "Noop").click();
      }),
    );
    const host = seats[moderator];
    await host.getByRole("region", { name: "Moderator dashboard" }).waitFor();
    assert.equal(await host.getByLabel("Target").count(), 0);
    await host.getByText(/Last words ·/).waitFor();
    await host
      .getByText(/Last words ·/)
      .waitFor({ state: "detached", timeout: 24000 });

    await Promise.all(
      living
        .filter((i) => i !== victim)
        .map(async (i) => {
          await seats[i].getByLabel("Target").selectOption(address(wolf));
          await button(seats[i], "Cast public vote").click();
        }),
    );

    await host
      .getByText("Match archive", { exact: true })
      .waitFor({ timeout: 24000 });
    await Promise.all(
      living.map((i) =>
        seats[i].getByRole("button", { name: /Challenge ·/ }).click(),
      ),
    );
    await host.getByText("Challenges logged · 5").waitFor();
    const closed = await (
      await host.request.post(url + "/inspect", { data: { game: room } })
    ).json();
    assert.equal(closed.result.winner, "village");
    assert.deepEqual(closed.challenges.sort(), living.map(address).sort());
    await button(host, "Release test credits").click();
    await host.getByText("Practice credits released").waitFor();
    console.log(
      "Independent browsers · leader replacement, concurrent setup, night, votes, five challenges and settlement passed",
    );
  } finally {
    await Promise.all(pages.filter((p) => !p.isClosed()).map((p) => p.close()));
  }
}
