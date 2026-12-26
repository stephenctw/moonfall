import { demos } from "../../infrastructure/networking/players";
import {
  deal,
  draw,
  move,
  register,
  reveal,
  role,
  seats,
  temporaryKeys,
  huntOrder,
} from "./crypto";
import type { Command, Game } from "./model";

export const standalone = import.meta.env.MODE === "showcase";
export type Mode = "solo" | "duo" | "watch" | "cheat" | "wrongVillager";
type Input = { actor: string; command: Command };
export type Snapshot = { game: Game; outputs: unknown[]; inputs: Input[] };

function choose(players: string[], actor: string) {
  const others = players.filter((p) => p !== actor);
  return others[Math.floor(Math.random() * others.length)] ?? actor;
}

export function humanSeats(g: Game, mode: Mode) {
  return seats(g).slice(0, mode === "solo" ? 1 : mode === "duo" ? 2 : 0);
}

export function decision(g: Game, mode: Mode) {
  if (g.phase === "night" || g.phase === "vote")
    return humanSeats(g, mode).find((p) => g.pending.includes(p));
}

// A seat decrypts only its own role. The moderator resolves encrypted orders.
async function action(
  g: Game,
  actor: string,
  mode: Mode,
  target?: string,
): Promise<[string, unknown]> {
  switch (g.phase) {
    case "draw":
      return ["draw", await draw(g, actor)];
    case "deal":
      return ["deal", await deal(g)];
    case "confirm":
      if (!["V", "W"].includes(await role(g, actor)))
        throw Error("Role delivery failed");
      return ["confirm", null];
    case "night": {
      const wolf = (await role(g, actor)) === "W";
      const order = wolf
        ? String(seats(g).indexOf(target ?? choose(g.alive, actor)))
        : "-";
      return ["move", await move(g, actor, order)];
    }
    case "resolve": {
      const order = await huntOrder(g);
      if (!order?.target) throw Error("Missing wolf order");
      // Demonstrate one false announcement. Later hunts resolve normally.
      if (g.round === 1) {
        if (mode === "cheat") return ["kill", order.wolf];
        if (mode === "wrongVillager") {
          const other = g.alive.find(
            (p) => p !== order.wolf && p !== order.target,
          );
          if (!other) throw Error("No other villager available");
          return ["kill", other];
        }
      }
      return ["kill", order.target];
    }
    case "vote":
      return ["vote", target ?? choose(g.candidates, actor)];
    case "reveal":
    case "audit":
      return [g.phase, reveal(g, actor)];
    case "closed":
      return ["challenge", null];
    default:
      throw Error("Unexpected practice phase");
  }
}

export function practice(mode: Mode) {
  const id = "demo-" + crypto.randomUUID().slice(0, 18);
  const clear = temporaryKeys(id);
  const worker = standalone
    ? new Worker(new URL("runtime/worker.js", document.baseURI))
    : null;
  const controller = new AbortController();
  async function run(inputs: Input[]): Promise<Snapshot> {
    controller.signal.throwIfAborted();
    const result = worker
      ? await new Promise<Snapshot & { error?: string }>((resolve, reject) => {
          worker.onmessage = (e) => resolve(e.data);
          worker.onerror = (e) => reject(Error(e.message));
          worker.postMessage(inputs);
        })
      : await (
          await fetch("/demo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(inputs),
            signal: controller.signal,
          })
        ).json();
    if (result.error) throw Error(result.error);
    return { ...result, inputs };
  }
  function input(
    actor: string,
    turn: number,
    action: string,
    value: unknown,
  ): Input {
    return {
      actor,
      command: {
        game: id,
        version: 1,
        stake: 2500,
        fee: 100,
        turn,
        action,
        value,
      },
    };
  }
  return {
    dispose() {
      controller.abort();
      worker?.terminate();
      clear();
    },
    async start() {
      return run(
        await Promise.all(
          demos.map(async (p, i) =>
            input(p, 1, i ? "join" : "create", await register(id, p)),
          ),
        ),
      );
    },
    async next({ game: g, inputs }: Snapshot, target?: string) {
      const human = decision(g, mode);
      if (human && target === undefined) throw Error("Waiting for a player");
      const actors =
        g.phase === "closed" ? [seats(g)[0]] : human ? [human] : g.pending;
      const batch = await Promise.all(
        actors.map(async (p) =>
          input(p, g.turn, ...(await action(g, p, mode, target))),
        ),
      );
      return run([...inputs, ...batch]);
    },
  };
}
