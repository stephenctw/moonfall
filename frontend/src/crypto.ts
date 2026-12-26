import { type Game, app } from "./network";
const api = crypto.subtle,
  encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const unpack = (s: string) =>
  Uint8Array.from(s.match(/../g)!, (byte) => parseInt(byte, 16));
const algorithm = { name: "ECDH", namedCurve: "P-256" };
const storage = (id: string, who: string, pub: string) =>
  ["moonfall", app, id, who, pub].join("/");
export async function register(id: string, who: string) {
  const pair = await api.generateKey(algorithm, true, ["deriveBits"]);
  const pub = hex(await api.exportKey("raw", pair.publicKey));
  localStorage.setItem(
    storage(id, who, pub),
    JSON.stringify({ pub, key: await api.exportKey("jwk", pair.privateKey) }),
  );
  return pub;
}
function mine(g: Game, who: string) {
  const data = JSON.parse(
    localStorage.getItem(storage(g.id, who, g.keys[who])) || "{}",
  );
  if (!data.key || data.pub !== g.keys[who])
    throw Error("Return to the browser that joined this room.");
  return data.key;
}
export function reveal(g: Game, who: string) {
  return hex(
    Uint8Array.from(
      atob(mine(g, who).d.replace(/-/g, "+").replace(/_/g, "/")),
      (s) => s.charCodeAt(0),
    ).buffer,
  );
}
async function exchange(
  g: Game,
  who: string,
  p: string,
  kind: string,
  plain?: string,
) {
  const peer = who === g.moderator ? p : g.moderator;
  const key = await api.importKey("jwk", mine(g, who), algorithm, false, [
    "deriveBits",
  ]);
  const other = await api.importKey(
    "raw",
    unpack(g.keys[peer]),
    algorithm,
    false,
    [],
  );
  const bits = await api.deriveBits({ name: "ECDH", public: other }, key, 256);
  const aes = await api.importKey(
    "raw",
    await api.digest("SHA-256", bits),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const additionalData = encoder.encode([g.id, kind, p].join(":"));
  if (plain !== undefined) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return (
      hex(iv.buffer) +
      hex(
        await api.encrypt(
          { name: "AES-GCM", iv, additionalData },
          aes,
          encoder.encode(plain),
        ),
      )
    );
  }
  const box = unpack(kind === "role" ? g.roles[p] : g.moves[p]);
  try {
    return new TextDecoder().decode(
      await api.decrypt(
        { name: "AES-GCM", iv: box.slice(0, 12), additionalData },
        aes,
        box.slice(12),
      ),
    );
  } catch {
    return "?";
  }
}
export const seats = (g: Game) =>
  Object.keys(g.keys).filter((p) => p !== g.moderator);
export async function deal(g: Game) {
  const players = seats(g);
  const draw = await hash(
    "moonfall-draw-v1",
    g.id,
    reveal(g, g.moderator),
    ...players.flatMap((p) => [p, g.keys[p]]),
  );
  const wolf = Number(BigInt("0x" + draw) % BigInt(players.length));
  return Object.fromEntries(
    await Promise.all(
      players.map(async (p, i) => [
        p,
        await exchange(g, g.moderator, p, "role", i === wolf ? "W" : "V"),
      ]),
    ),
  );
}
export const role = (g: Game, p: string) => exchange(g, p, p, "role");
export const move = (g: Game, p: string, value: string) =>
  exchange(g, p, p, "move:" + g.round, value);
export async function victim(g: Game) {
  for (const p of g.alive) {
    if ((await exchange(g, g.moderator, p, "role")) === "W") {
      const value = await exchange(g, g.moderator, p, "move:" + g.round);
      return seats(g)[Number(value)];
    }
  }
}

async function hash(...parts: (string | number)[]) {
  return hex(await api.digest("SHA-256", encoder.encode(parts.join(":"))));
}
export async function commit(g: Game, who: string, target: string) {
  const turn = g.phase === "open" ? g.turn - 1 : g.turn;
  const salt = await hash(
    "moonfall-salt-v1",
    g.id,
    turn,
    who,
    reveal(g, who),
    target,
  );
  return {
    digest: await hash("moonfall-ballot-v1", g.id, turn, who, target, salt),
    salt,
  };
}
export async function opening(g: Game, who: string) {
  for (const target of g.candidates) {
    const { digest, salt } = await commit(g, who, target);
    if (digest === g.commitments[who]) return { target, salt };
  }
  throw Error("Cannot recover this vote from the current game key.");
}

async function backupKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (password.length < 12) throw Error("Use at least 12 characters.");
  const material = await api.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return api.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function backup(g: Game, who: string, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = encoder.encode(storage(g.id, who, g.keys[who]));
  const key = await backupKey(password, salt);
  const data = await api.encrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    encoder.encode(JSON.stringify(mine(g, who))),
  );
  return JSON.stringify({
    version: 1,
    salt: hex(salt.buffer),
    iv: hex(iv.buffer),
    data: hex(data),
  });
}
export async function restore(
  g: Game,
  who: string,
  password: string,
  text: string,
) {
  const { version, salt, iv, data } = JSON.parse(text);
  if (
    version !== 1 ||
    !/^[0-9a-f]{32}$/.test(salt) ||
    !/^[0-9a-f]{24}$/.test(iv)
  )
    throw Error("Invalid backup");
  const pub = g.keys[who],
    id = storage(g.id, who, pub);
  const decoded = await api.decrypt(
    { name: "AES-GCM", iv: unpack(iv), additionalData: encoder.encode(id) },
    await backupKey(password, unpack(salt)),
    unpack(data),
  );
  const key = JSON.parse(new TextDecoder().decode(decoded));
  await api.importKey("jwk", key, algorithm, false, ["deriveBits"]);
  const point = await api.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: key.x, y: key.y },
    algorithm,
    true,
    [],
  );
  if (hex(await api.exportKey("raw", point)) !== pub) throw Error("Wrong key");
  localStorage.setItem(id, JSON.stringify({ pub, key }));
}
