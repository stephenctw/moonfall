import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { waitingRelay } from "../../infrastructure/networking/waiting.mjs";

function setup(t, registered = async (id) => id === "used") {
  const app = "0x" + "AB".repeat(20);
  const connect = waitingRelay(app, registered);
  const peers = new Map();
  return () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const who = account.address.toLowerCase();
    const peer = new EventEmitter();
    let nonce, rooms, error, pulse;
    peer.readyState = 1;
    peer.send = (raw) => {
      const data = JSON.parse(raw);
      if (data.pulse) {
        pulse = data;
        return;
      }
      rooms = data.rooms;
      if (data.nonce) {
        nonce = data.nonce;
        error = data.error;
      }
    };
    const close = () => {
      peer.readyState = 3;
      peer.emit("close");
    };
    peer.ping = () => peer.emit("pong");
    peer.terminate = close;
    t.after(close);
    connect(peer);
    const api = {
      who,
      close,
      room: () => rooms[0],
      pulse: () => pulse,
      async readyAll(terms = {}) {
        for (const p of rooms[0].players)
          assert.ok(await peers.get(p).send("ready", terms));
      },
      async send(action, overrides = {}) {
        const revision = rooms[0]?.revision ?? "new";
        const req = {
          action,
          nickname: "Player" + who.slice(-10),
          id: "village",
          who,
          stake: 2500,
          fee: 100,
          revision,
          ...overrides,
        };
        if (["create", "join", "again", "done", "online"].includes(action)) {
          req.signature = await account.signMessage({
            message: [
              "Moonfall waiting room only",
              app.toLowerCase(),
              action,
              req.id,
              req.who,
              req.stake,
              req.fee,
              req.revision,
              req.signedName ?? req.nickname,
              req.capacity ?? 6,
              req.discussion ?? 0,
              req.avatar ?? "",
              (req.invited ?? []).join(","),
              ...((req.signedLanguage ?? req.language)
                ? [req.signedLanguage ?? req.language]
                : []),
              nonce,
            ].join(" / "),
          });
        }
        await peer.listeners("message")[0](JSON.stringify(req));
        return !error;
      },
    };
    peers.set(who, api);
    return api;
  };
}

test("reservations reject impersonation, used names and stale rosters", async (t) => {
  const connect = setup(t),
    a = connect(),
    b = connect(),
    c = connect();
  assert.equal(await a.send("create", { id: "used" }), false);
  assert.ok(await a.send("create"));
  const revision = a.room().revision;
  assert.equal(await b.send("join", { who: c.who }), false);
  assert.equal(await a.send("join"), false);
  assert.equal(await a.send("begin"), false);
  assert.ok(await b.send("join"));
  assert.equal(await c.send("join", { revision }), false);
  assert.equal(await c.send("leave", { who: a.who }), false);
  a.close();
  assert.deepEqual(b.room().players, [b.who]);
  assert.ok(await b.send("leave"));
  assert.equal(c.room(), undefined);
});

test("only the connected leader can freeze six seats, with no further signature", async (t) => {
  const connect = setup(t),
    leader = connect(),
    other = connect();
  assert.ok(await leader.send("create"));
  for (let i = 0; i < 5; i++) assert.ok(await connect().send("join"));
  assert.equal(await other.send("join"), false);
  assert.equal(await other.send("begin", { who: leader.who }), false);
  assert.equal(await leader.send("begin"), false);
  await leader.readyAll();
  assert.ok(await leader.send("begin"));
  assert.ok(other.room().starting);
  assert.equal(await leader.send("leave"), false);
  assert.equal(await leader.send("begin"), false);
});

test("two simultaneous joins for the last seat cannot overbook", async (t) => {
  const connect = setup(t),
    a = connect();
  assert.ok(await a.send("create"));
  for (let i = 0; i < 4; i++) assert.ok(await connect().send("join"));
  const revision = a.room().revision;
  const results = await Promise.all(
    [connect(), connect()].map((p) => p.send("join", { revision })),
  );
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(new Set(a.room().players).size, 6);
});

test("the relay binds the room name, fee and stake to the reservation", async (t) => {
  const connect = setup(t),
    leader = connect(),
    seat = connect();
  for (const terms of [
    { id: "A B" },
    { id: "a".repeat(33) },
    { stake: 2400 },
    { stake: 20100 },
    { stake: 2501 },
    { fee: 101 },
    { fee: 0 },
    { stake: 0, fee: 1 },
  ]) {
    assert.equal(await leader.send("create", terms), false);
    assert.equal(leader.room(), undefined);
  }
  assert.ok(await leader.send("create"));
  for (const terms of [{ stake: 2600 }, { fee: 90 }, { id: "other" }])
    assert.equal(await seat.send("join", terms), false);
  assert.ok(await seat.send("join"));
});

test("failed inspection and a closed socket cannot leave phantom rooms", async (t) => {
  let resume;
  const connect = setup(t, (id) => {
    if (id === "offline") throw Error("inspection unavailable");
    return new Promise((resolve) => {
      resume = resolve;
    });
  });
  const leader = connect(),
    observer = connect();
  assert.equal(await leader.send("create", { id: "offline" }), false);
  const pending = leader.send("create");
  await new Promise((resolve) => setImmediate(resolve));
  leader.close();
  resume(false);
  await pending;
  assert.equal(observer.room(), undefined);
});

test("abandoned waiting rooms expire without a registration", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 100000 });
  const leader = setup(t)();
  assert.ok(await leader.send("create"));
  t.mock.timers.tick(1799999);
  assert.ok(leader.room());
  t.mock.timers.tick(1);
  assert.equal(leader.room(), undefined);
});

for (const accepted of [true, false]) {
  test(
    "registration freeze " +
      (accepted
        ? "clears after guest acceptance"
        : "reopens and drops disconnected seats after cancellation"),
    async (t) => {
      t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 100000 });
      let exists = false;
      const connect = setup(t, async () => exists);
      const leader = connect();
      assert.ok(await leader.send("create"));
      for (let i = 0; i < 5; i++) assert.ok(await connect().send("join"));
      const observer = connect();
      assert.equal(await leader.send("begin"), false);
      await leader.readyAll();
      assert.ok(await leader.send("begin"));
      leader.close();
      assert.equal(observer.room().players.length, 6);
      exists = accepted;
      t.mock.timers.tick(3000);
      await new Promise((resolve) => setImmediate(resolve));
      if (accepted) assert.equal(observer.room(), undefined);
      else {
        assert.ok(observer.room().starting);
        t.mock.timers.setTime(220000);
        t.mock.timers.tick(3000);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(observer.room().starting, 0);
        assert.equal(observer.room().players.length, 5);
        assert.ok(await observer.send("join"));
      }
    },
  );
}

test("reservations bind names, reject duplicates and release them on leave", async (t) => {
  const connect = setup(t),
    a = connect(),
    b = connect();
  assert.equal(await a.send("create", { nickname: "" }), false);
  assert.equal(
    await a.send("create", { nickname: "Nova", signedName: "Vega" }),
    false,
  );
  assert.ok(await a.send("create", { nickname: "Nova" }));
  assert.equal(await b.send("join", { nickname: "nova" }), false);
  assert.ok(await b.send("join", { nickname: "小月" }));
  assert.deepEqual(a.room().names, { [a.who]: "Nova", [b.who]: "小月" });
  assert.ok(await b.send("leave"));
  assert.deepEqual(a.room().names, { [a.who]: "Nova" });
  assert.ok(await b.send("join", { nickname: "小月" }));
  b.close();
  assert.deepEqual(a.room().names, { [a.who]: "Nova" });
});

test("a Pack reservation binds the size, discussion and avatar", async (t) => {
  const connect = setup(t),
    host = connect(),
    guest = connect();
  const terms = { capacity: 9, discussion: 30, avatar: "🌲", stake: 0, fee: 0 };
  assert.equal(await host.send("create", { capacity: 9, fee: 101 }), false);
  assert.ok(await host.send("create", terms));
  assert.equal(await guest.send("join", { ...terms, discussion: 0 }), false);
  assert.equal(
    await guest.send("join", { ...terms, avatar: "unknown" }),
    false,
  );
  assert.ok(await guest.send("join", terms));
  assert.equal(host.room().avatars[guest.who], "🌲");
  for (let i = 2; i < 9; i++) assert.ok(await connect().send("join", terms));
  assert.equal(await connect().send("join", terms), false);
  await host.readyAll(terms);
  assert.ok(await host.send("begin", terms));
});

test("rematch requires fresh reservations from the invited wallets", async (t) => {
  const connect = setup(t),
    friends = Array.from({ length: 6 }, () => connect()),
    outsider = connect();
  const invited = friends.map((f) => f.who);
  assert.ok(await friends[0].send("create", { invited }));
  assert.equal(await outsider.send("join"), false);
  assert.equal(await outsider.send("join", { invited }), false);
  assert.equal(await friends[0].send("begin", { invited }), false);
  for (const friend of friends.slice(1))
    assert.ok(await friend.send("join", { invited }));
  await friends[0].readyAll({ invited });
  assert.ok(await friends[0].send("begin", { invited }));
});

test("nine paid reservations bind the stake, fee and capacity before registration", async (t) => {
  const connect = setup(t),
    host = connect(),
    guest = connect();
  const terms = {
    capacity: 9,
    discussion: 30,
    stake: 2500,
    fee: 50,
    avatar: "🌲",
  };
  assert.ok(await host.send("create", terms));
  for (const altered of [
    { stake: 2600 },
    { fee: 49 },
    { capacity: 6 },
    { stake: 0, fee: 0 },
  ])
    assert.equal(await guest.send("join", { ...terms, ...altered }), false);
  assert.ok(await guest.send("join", terms));
  for (let i = 2; i < 9; i++) assert.ok(await connect().send("join", terms));
  await host.readyAll(terms);
  assert.ok(await host.send("begin", terms));
  assert.equal(host.room().stake, 2500);
  assert.equal(host.room().players.length, 9);
});

test("heartbeat requires authenticated presence and a wallet may change its rematch vote", async (t) => {
  const connect = setup(t);
  const table = Array.from({ length: 6 }, connect),
    [mod, guest] = table;
  const invited = table.map((p) => p.who);
  await guest.send("pulse", { who: mod.who });
  assert.deepEqual(guest.pulse().present, []);
  assert.ok(await mod.send("online"));
  await mod.send("pulse");
  await guest.send("pulse");
  assert.deepEqual(guest.pulse().present, [mod.who]);
  assert.ok(await mod.send("again", { invited }));
  await guest.send("pulse");
  assert.equal(guest.pulse().votes[mod.who], "yes");
  assert.equal(await guest.send("done", { who: mod.who, invited }), false);
  assert.ok(await mod.send("done", { invited }));
  mod.close();
  await guest.send("pulse");
  assert.equal(guest.pulse().votes[mod.who], "no");
  assert.deepEqual(guest.pulse().present, []);
});

test("a socket cannot impersonate readiness and roster changes clear all votes", async (t) => {
  const connect = setup(t);
  const [lead, ...others] = Array.from({ length: 6 }, () => connect());
  await lead.send("create");
  for (const guest of others) await guest.send("join");
  assert.equal(await lead.send("ready", { who: others[1].who }), false);
  await lead.readyAll();
  assert.equal(await lead.send("unready"), true);
  assert.equal(await lead.send("begin"), false);
  await others[0].send("leave");
  assert.deepEqual(lead.room().ready, []);
  await connect().send("join");
  assert.equal(await lead.send("begin"), false);
});

test("room language is signed and must match on join", async (t) => {
  const connect = setup(t),
    a = connect(),
    b = connect();
  assert.equal(
    await a.send("create", { language: "en", signedLanguage: "zh-Hant" }),
    false,
  );
  assert.ok(await a.send("create", { language: "zh-Hant" }));
  assert.equal(a.room().language, "zh-Hant");
  assert.equal(await b.send("join", { language: "en" }), false);
  assert.ok(await b.send("join", { language: "zh-Hant" }));
});

test("rejected joins preserve all ready votes and the host can begin", async (t) => {
  const connect = setup(t),
    host = connect();
  assert.ok(await host.send("create"));
  for (let i = 1; i < 6; i++) assert.ok(await connect().send("join"));
  await host.readyAll();
  const before = structuredClone(host.room());
  for (const peer of [connect(), host]) {
    assert.equal(await peer.send("join"), false);
    assert.deepEqual(peer.room(), before);
  }
  assert.ok(await host.send("begin"));
});
