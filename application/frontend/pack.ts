/** Pack player choices and the moderator's resolution of encrypted orders. */
import { exchange, NOOP, readRole, role, seats, teammate } from "./crypto";
import type { Game } from "./model";

function targetAt(g: Game, raw: string) {
  const seat = /^[0-7]$/.test(raw) ? seats(g)[Number(raw)] : undefined;
  return seat && g.alive.includes(seat) ? seat : undefined;
}
function order(
  g: Game,
  who: string,
  p: string,
  stage: Game["stage"],
  round = g.round,
) {
  const tag = stage + ":" + round;
  return exchange(
    g,
    who,
    p,
    "move:" + tag,
    undefined,
    g.orders[tag]?.[p] ?? g.moves[p],
  );
}
function report(g: Game, p: string, stage: Game["stage"]) {
  const tag = stage + ":" + g.round;
  return exchange(g, p, p, "report:" + tag, undefined, g.visions[tag][p]);
}
async function stock(g: Game, who: string, p: string) {
  let heal = true,
    poison = true;
  for (let i = 1; i < g.round; i++) {
    const used = await order(g, who, p, "potion", i);
    if (used === "+") heal = false;
    if (/^[0-7]$/.test(used)) poison = false;
  }
  return { heal, poison };
}
export async function packChoices(g: Game, p: string) {
  const r = await role(g, p);
  const others = g.alive.filter((a) => a !== p);
  if (g.stage === "hunt") {
    if (r === "W")
      return { label: "Hunt", options: g.alive, mate: await teammate(g, p) };
    if (r === "S") return { label: "Inspect", options: others };
  }
  if (g.stage === "potion" && r === "C") {
    const { heal, poison } = await stock(g, p, p);
    const prey = heal ? targetAt(g, await report(g, p, "hunt")) : undefined;
    return {
      label: "Poison",
      options: poison ? others : [],
      prey,
      canHeal: !!prey && prey !== p,
      pass: true,
    };
  }
  if (
    r === "H" &&
    ((g.stage === "shot" && (await report(g, p, "potion")) === "+") ||
      (g.stage === "ballot" && g.victim === p))
  )
    return { label: "Shoot", options: others, pass: true };
  return { label: "Noop", options: [] as string[] };
}

type Roles = Record<string, string>;

async function target(g: Game, p: string, stage: Game["stage"]) {
  const seat = targetAt(g, await order(g, g.moderator, p, stage));
  return stage === "hunt" || seat !== p ? seat : undefined;
}

async function firstAttack(g: Game, roles: Roles) {
  // InputBox order alone breaks conflicts. Object keys can be reordered by a client.
  for (const e of g.history) {
    if (e.turn !== g.hunt_turn || e.action !== "move" || roles[e.actor] !== "W")
      continue;
    const prey = await target(g, e.actor, "hunt");
    if (prey) return prey;
  }
}

async function sendReports(g: Game, reports: Record<string, string>) {
  const tag = "report:" + g.stage + ":" + g.round;
  return Object.fromEntries(
    await Promise.all(
      g.alive.map(async (p) => [
        p,
        await exchange(g, g.moderator, p, tag, reports[p] ?? NOOP),
      ]),
    ),
  );
}

async function casualties(
  g: Game,
  prey?: string,
  poison?: string,
  hunter?: string,
) {
  const deaths = new Set([prey, poison]);
  if (hunter && hunter === prey && hunter !== poison)
    deaths.add(await target(g, hunter, g.stage));
  return g.alive.filter((p) => deaths.has(p));
}

export async function resolvePack(g: Game) {
  const roles: Roles = Object.fromEntries(
    await Promise.all(
      g.alive.map(async (p) => [p, await readRole(g, g.moderator, p)]),
    ),
  );
  const find = (role: string) => g.alive.find((p) => roles[p] === role);
  const hunter = find("H");
  if (g.stage === "ballot") return casualties(g, g.victim, undefined, hunter);

  let prey = await firstAttack(g, roles);
  const witch = find("C");
  const potions = witch && (await stock(g, g.moderator, witch));
  if (g.stage === "hunt") {
    const reports: Record<string, string> = {};
    const seer = find("S");
    if (seer) {
      const scan = await target(g, seer, "hunt");
      if (scan && scan !== seer)
        reports[seer] = roles[scan] === "W" ? "W" : "V";
    }
    if (witch && potions && potions.heal && prey)
      reports[witch] = String(seats(g).indexOf(prey));
    return sendReports(g, reports);
  }

  let poison: string | undefined;
  if (witch && potions) {
    const choice = await order(g, g.moderator, witch, "potion");
    if (choice === "+" && potions.heal && prey !== witch) prey = undefined;
    const seat = targetAt(g, choice);
    if (potions.poison && seat !== witch) poison = seat;
  }
  if (g.stage === "potion") {
    const eligible = hunter && hunter === prey && hunter !== poison;
    return sendReports(g, eligible ? { [hunter]: "+" } : {});
  }
  return casualties(g, prey, poison, hunter);
}
export async function vision(g: Game, p: string) {
  return {
    target: seats(g)[Number(await order(g, p, p, "hunt"))],
    answer: await report(g, p, "hunt"),
  };
}
