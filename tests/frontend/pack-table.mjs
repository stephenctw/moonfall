import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

export async function packTable(browser, url) {
  const pages = [],
    room = "pack-" + Date.now(),
    seat = (i) => "0x" + String(i + 1).padStart(40, "0");
  const button = (i, name) =>
    pages[i].getByRole("button", { name, exact: true });
  const state = async () =>
    (
      await pages[0].request.post(url + "/inspect", { data: { game: room } })
    ).json();
  const order = async (i, label, target) => {
    await button(i, label).waitFor();
    await pages[i].getByLabel("Target").selectOption(seat(target));
    await button(i, label).click();
  };
  try {
    for (let i = 0; i < 9; i++) {
      const p = await browser.newPage();
      pages.push(p);
      p.setDefaultTimeout(30000);
      await p.goto(url);
      await p.getByLabel("Demo seat").selectOption({ index: i });
      if (i) await p.locator(".room").filter({ hasText: room }).click();
      else {
        await p.getByLabel("Table size").selectOption("9");
        await p.getByLabel("Seat deposit").selectOption("1");
        await p.getByLabel("Gas price").fill("0.05");
        await p.getByText("Each seat · 2500 test CTSI").waitFor();
        await p.getByPlaceholder("pine-hollow").fill(room);
      }
      await p.getByLabel("Display name").fill("Moon " + i);
      await button(i, i ? "Join room" : "Create room").click();
      await p.getByText(i + 1 + "/9 ready", { exact: true }).waitFor();
    }
    await button(0, "Start registration").click();
    await pages[0].getByText("1/9 seated", { exact: true }).waitFor();
    await Promise.all(
      pages
        .slice(1)
        .map((_, i) => button(i + 1, "Register seat · 2500 test CTSI").click()),
    );
    await Promise.all(
      pages.map((p) =>
        p.getByText("Night falls", { exact: true }).waitFor({ timeout: 60000 }),
      ),
    );
    const game = await state();
    assert.equal(new Set(Object.values(game.keys)).size, 9);
    const mod = pages.findIndex((_, i) => game.moderator === seat(i));
    const roles = await Promise.all(
      pages.map((p, i) =>
        i === mod
          ? "Moderator"
          : p
              .getByRole("heading", {
                name: /^(Werewolf|Villager|Hunter|Seer|Witch)$/,
              })
              .innerText(),
      ),
    );
    assert.deepEqual([...roles].sort(), [
      "Hunter",
      "Moderator",
      "Seer",
      "Villager",
      "Villager",
      "Villager",
      "Werewolf",
      "Werewolf",
      "Witch",
    ]);
    const wolf = roles.indexOf("Werewolf"),
      mate = roles.lastIndexOf("Werewolf"),
      hunter = roles.indexOf("Hunter"),
      seer = roles.indexOf("Seer"),
      witch = roles.indexOf("Witch");
    await Promise.all(
      [wolf, mate, mod, seer].map(async (i) => {
        await button(i, "Join chat").click();
        await button(i, "Leave chat").waitFor();
      }),
    );
    await pages[wolf].getByLabel("Wolf message").fill("choose the moon");
    await button(wolf, "Send privately").click();
    await pages[mate].getByText(/choose the moon/).waitFor();
    for (const i of [mod, seer]) {
      assert.equal(await pages[i].getByText(/choose the moon/).count(), 0);
      assert.equal(await pages[i].getByLabel("Wolf message").count(), 0);
    }
    assert.equal(await pages[mod].locator("#chat input").count(), 0);
    // Losing the moderator's connection must not leak a private order or stall
    // the next stage once the room reconnects.
    // Restore on a fresh browser with no local storage or session signer.
    const former = pages[mod];
    await former.getByText("Back up or restore this seat").click();
    const passphrase = "temporary practice backup";
    await former.getByLabel(/Backup passphrase/).fill(passphrase);
    const [download] = await Promise.all([
      former.waitForEvent("download"),
      button(mod, "Download encrypted key").click(),
    ]);
    const backup = await readFile(await download.path());
    await former.close();
    const host = await browser.newPage();
    host.setDefaultTimeout(20000);
    pages[mod] = host;
    await host.goto(url + "/?room=" + room);
    await host.getByLabel("Demo seat").selectOption({ index: mod });
    await button(mod, "Restore this seat").click();
    await host.getByLabel(/Backup passphrase/).fill(passphrase);
    await host.getByLabel("Restore encrypted key").setInputFiles({
      name: "seat.json",
      mimeType: "application/json",
      buffer: backup,
    });
    await host.getByText("Game key restored.").waitFor();
    await button(mod, "Join chat").click();
    await button(mod, "Leave chat").waitFor();
    await host.context().setOffline(true);
    await host.locator(".lost-link").waitFor();
    await order(wolf, "Hunt", hunter);
    await button(wolf, "Hunt").waitFor({ state: "detached" });
    await Promise.all([
      order(mate, "Hunt", seer),
      order(seer, "Inspect", wolf),
    ]);
    await host.context().setOffline(false);
    await host.locator(".lost-link").waitFor({ state: "detached" });
    await button(witch, "Save Moon " + hunter).waitFor();
    await button(witch, "Pass").click();
    await order(hunter, "Shoot", wolf);
    const voters = pages
      .map((_, i) => i)
      .filter((i) => ![mod, hunter, wolf].includes(i));
    await Promise.all(voters.map((i) => order(i, "Cast public vote", mate)));
    await pages[mod]
      .getByText("Match archive", { exact: true })
      .waitFor({ timeout: 60000 });
    for (const i of [wolf, seer, mod]) {
      await pages[i].getByText("Post-game discussion").waitFor();
      await button(i, "Leave chat").waitFor();
    }
    await pages[wolf].getByLabel("Chat message").fill("Good game, village");
    await button(wolf, "Send").click();
    for (const i of [wolf, seer, mod])
      await pages[i].getByText(/Good game, village/).waitFor();
    assert.equal(await button(wolf, "Join voice").count(), 0);
    assert.equal(await pages[mod].locator("#chat input").count(), 0);
    await pages[mod].getByText("Verify independently", { exact: true }).click();
    await button(mod, "Run local replay").click();
    await pages[mod].getByText(/Local replay and payouts agree/).waitFor();
    await pages[mod].getByText(/Voting breakdown/).click();
    await button(mod, "Jump to last ballot").click();
    const explorer = await browser.newPage();
    try {
      await explorer.goto(url + "/?view=explore&match=" + room);
      await explorer.getByText("Match history", { exact: true }).waitFor();
      assert.equal(
        await explorer.getByRole("button", { name: "Join chat" }).count(),
        0,
      );
      assert.equal(
        await explorer.getByRole("button", { name: "Register seat" }).count(),
        0,
      );
      assert.equal(await explorer.getByLabel("Demo seat").count(), 0);
    } finally {
      await explorer.close();
    }
    const closed = await state();
    assert.equal(closed.result.status, "verified");
    assert.equal(closed.result.winner, "village");
    assert.equal(closed.result.payouts.deployer, 900);
    assert.equal(
      Object.values(closed.result.payouts).reduce((sum, p) => sum + p, 0),
      22500,
    );
    assert.equal(closed.history.filter((e) => e.action === "vote").length, 6);
    console.log(
      "Nine independent Pack browsers · private chat, competing attacks, Seer, Witch, Hunter, ballots and audit passed",
    );
  } catch (e) {
    for (const p of pages)
      console.error((await p.locator("body").innerText()).slice(0, 900));
    throw e;
  } finally {
    await Promise.all(pages.map((p) => p.close()));
  }
}
