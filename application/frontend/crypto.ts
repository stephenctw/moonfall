import { type Game } from "./model";
const app = import.meta.env.VITE_APP;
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
const temporary = new Map<string, Map<string, JsonWebKey>>();
export function temporaryKeys(id: string) {
  const keys = new Map<string, JsonWebKey>();
  temporary.set(id, keys);
  return () => temporary.delete(id);
}
export async function register(id: string, who: string, legacy = false) {
  const keys = temporary.get(id);
  const pair = await api.generateKey(algorithm, true, ["deriveBits"]);
  const pub = hex(await api.exportKey("raw", pair.publicKey));
  const key = await api.exportKey("jwk", pair.privateKey);
  if (keys) keys.set(pub, key);
  else
    localStorage.setItem(storage(id, who, pub), JSON.stringify({ pub, key }));
  if (legacy) return pub;
  const seed = await hash("moonfall-seed-v1", id, who, key.d!);
  return { key: pub, commit: await hash("moonfall-commit-v1", id, who, seed) };
}
export function draw(g: Game, who: string) {
  return hash("moonfall-seed-v1", g.id, who, mine(g, who).d);
}
export function hasSeat(g: Game, who: string) {
  try {
    return !!mine(g, who);
  } catch {
    return false;
  }
}
function mine(g: Pick<Game, "id" | "keys">, who: string) {
  const keys = temporary.get(g.id);
  if (keys) {
    const key = keys.get(g.keys[who]);
    if (!key) throw Error("Missing practice key");
    return key;
  }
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
  const box = unpack(
    kind === "role"
      ? g.roles[p]
      : kind.startsWith("vision:")
        ? g.visions[p]
        : g.moves[p],
  );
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
  if (g.capacity === 9) {
    const fields = [
      "moonfall-pack-v1",
      g.id,
      reveal(g, g.moderator),
      ...players.flatMap((p) => [p, g.keys[p]]),
    ];
    const boxes: Record<string, string> = {};
    for (const [i, r] of Array.from("WWSCHVVV").entries()) {
      const index = Number(
        BigInt("0x" + (await hash(...fields, i))) % BigInt(players.length),
      );
      const [p] = players.splice(index, 1);
      boxes[p] = await exchange(g, g.moderator, p, "role", r);
    }
    return boxes;
  }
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
// Only the moderator can open the surviving seats' boxes. Send one decision,
// never a role, player key or faction count.
export async function victoryCheck(g: Game) {
  const roles = await Promise.all(
    g.alive.map((p) => exchange(g, g.moderator, p, "role")),
  );
  if (roles.some((r) => !validRole(g, r))) return "finish";
  const wolves = roles.filter((r) => r === "W").length;
  return wolves === 0 || wolves >= roles.length - wolves
    ? "finish"
    : "continue";
}
export async function huntOrder(g: Game) {
  for (const p of g.alive) {
    if ((await exchange(g, g.moderator, p, "role")) === "W") {
      const value = await exchange(g, g.moderator, p, "move:" + g.round);
      return { wolf: p, target: seats(g)[Number(value)] };
    }
  }
}

export async function victim(g: Game) {
  return (await huntOrder(g))?.target;
}

async function hash(...parts: (string | number)[]) {
  return hex(await api.digest("SHA-256", encoder.encode(parts.join(":"))));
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
export async function backup(
  g: Pick<Game, "id" | "keys">,
  who: string,
  password: string,
) {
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

export function validRole(g: Game, r: string) {
  return r.length === 1 && (g.capacity === 9 ? "WVSCH" : "WV").includes(r);
}
export async function resolvePack(g: Game) {
  const live = g.alive,
    players = seats(g),
    offset = (g.round - 1) % live.length;
  const roles: Record<string, string> = {},
    targets: Record<string, string> = {},
    visions: Record<string, string> = {};
  for (const p of live) {
    roles[p] = await exchange(g, g.moderator, p, "role");
    const order = await exchange(g, g.moderator, p, "move:" + g.round);
    const target = players[Number(order)];
    if (target !== p && live.includes(target)) targets[p] = target;
  }
  const wolf = [...live.slice(offset), ...live.slice(0, offset)].find(
    (p) => roles[p] === "W" && targets[p],
  );
  const prey = wolf && targets[wolf];
  const fallen: string[] = [];
  if (prey && !live.some((p) => roles[p] === "C" && targets[p] === prey)) {
    fallen.push(prey);
    if (roles[prey] === "H" && targets[prey]) fallen.push(targets[prey]);
  }
  for (const p of live) {
    const answer =
      roles[p] === "S" && targets[p]
        ? roles[targets[p]] === "W"
          ? "W"
          : "V"
        : "-";
    visions[p] = await exchange(g, g.moderator, p, "vision:" + g.round, answer);
  }
  return { fallen, visions };
}
export async function vision(g: Game, p: string) {
  const order = await exchange(g, p, p, "move:" + g.round);
  const answer = await exchange(g, p, p, "vision:" + g.round);
  return { target: seats(g)[Number(order)], answer };
}
