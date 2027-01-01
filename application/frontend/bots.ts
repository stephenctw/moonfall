import type { Action } from "./model";
import { automaticPayload } from "./automatic";
import { packChoices } from "./pack";
import { discuss, type Discussion } from "./discussion";
import { seatNames } from "../../infrastructure/networking/names";
import {
  NOOP,
  validRole,
  move,
  register,
  role,
  seats,
  temporaryKeys,
  huntOrder,
} from "./crypto";
import type { Game } from "./model";

import {
  localAccounts,
  submitMoves,
  type Move as Input,
} from "../../infrastructure/cartesi/devnet";
export type Mode = "solo" | "duo" | "watch" | "cheat" | "wrongVillager";

export type Snapshot = {
  names: Record<string, string>;
  discussion?: Discussion;
  game: Game;
  outputs: unknown[];
  inputs: Input[];
};

function choose(players: string[], actor: string) {
  const others = players.filter((p) => p !== actor);
  return others[Math.floor(Math.random() * others.length)] ?? actor;
}

export function humanSeats(g: Game, mode: Mode) {
  return seats(g).slice(0, mode === "solo" ? 1 : mode === "duo" ? 2 : 0);
}

export function decision(g: Game, mode: Mode) {
  if (g.phase === "night" || g.phase === "vote") {
    const humans = humanSeats(g, mode);
    // In a practice hunt let humans submit before the bot batch, otherwise
    // a human wolf would always lose the race to their simulated partner.
    if (g.phase === "night" && g.capacity === 9 && g.stage === "hunt")
      return humans.find((p) => g.pending.includes(p));
    // Independent bots must finish their own turns before a human can time out.
    if (!g.pending.some((p) => !humans.includes(p)))
      return humans.find((p) => g.pending.includes(p));
  }
}

// A seat decrypts only its own role. The moderator resolves encrypted orders.
async function action(
  g: Game,
  actor: string,
  mode: Mode,
  target?: string,
): Promise<[Action, unknown]> {
  switch (g.phase) {
    case "draw":

    case "deal":
    case "check":
    case "audit":
      return [g.phase, await automaticPayload(g, actor, g.phase)];
    case "confirm":
      if (!validRole(g, await role(g, actor)))
        throw Error("Role delivery failed");
      return ["confirm", null];
    case "night": {
      if (g.capacity === 9) {
        let order = target;
        if (order === undefined) {
          const c = await packChoices(g, actor);
          if (c.canHeal) order = "+";
          else if (
            c.options.length &&
            (c.label !== "Poison" || Math.random() < 0.25)
          ) {
            const options = c.options.filter((p) => p !== c.mate);
            order = String(seats(g).indexOf(choose(options, actor)));
          } else order = NOOP;
        }
        return ["move", await move(g, actor, order)];
      }
      const active = (await role(g, actor)) !== "V";
      const order = active
        ? String(seats(g).indexOf(target ?? choose(g.alive, actor)))
        : NOOP;
      return ["move", await move(g, actor, order)];
    }
    case "resolve": {
      if (
        g.capacity === 9 ||
        g.round !== 1 ||
        (mode !== "cheat" && mode !== "wrongVillager")
      )
        return ["kill", await automaticPayload(g, actor, "kill")];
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
      if (!target) throw Error("Missing ballot choice");
      return ["vote", target];

    case "closed":
      return ["challenge", null];
    default:
      throw Error("Unexpected practice phase");
  }
}

export function practice(
  mode: Mode,
  chosen: string[],
  progress: (message: string) => void,
  capacity = 6,
) {
  const id = "bot-" + crypto.randomUUID().slice(0, 18);
  const clear = temporaryKeys(id);
  const controller = new AbortController();
  let discussion: Discussion | undefined;
  async function run(batch: Input[], previous?: Snapshot): Promise<Snapshot> {
    const result = await submitMoves(
      batch,
      previous?.game,
      controller.signal,
      progress,
    );
    progress("");
    const g: Game = result.game;
    const players = Object.keys(g.keys);
    const names = g.moderator
      ? seatNames(players, humanSeats(g, mode), chosen)
      : Object.fromEntries(players.map((p, i) => [p, "Seat " + (i + 1)]));
    if (g.phase === "vote" && discussion?.turn !== g.turn) {
      const { alive, candidates, turn, revotes, victim } = g;
      const previous: Record<string, string> = {};
      for (const event of g.history) {
        if (
          event.action === "vote" &&
          event.turn < turn &&
          typeof event.value === "string"
        )
          previous[event.actor] = event.value;
      }
      discussion = discuss(
        { alive, candidates, turn, revotes, victim },
        humanSeats(g, mode),
        previous,
        (p) => names[p],
      );
      // Each bot can bluff about its own orders without opening another seat.
      for (const line of discussion.lines) {
        if (
          !revotes &&
          (await role(g, line.actor)) === "W" &&
          Math.random() < 0.65
        ) {
          line.text =
            "I slept through it. " +
            names[discussion.choices[line.actor]] +
            " is the one I would question.";
        }
      }
    }
    return {
      game: g,
      names,
      inputs: [...(previous?.inputs ?? []), ...result.inputs],
      outputs: [...(previous?.outputs ?? []), ...result.outputs],
      discussion,
    };
  }
  function input(
    actor: string,
    turn: number,
    action: Action,
    value: unknown,
  ): Input {
    return {
      actor,
      command: {
        game: id,
        version: 1,
        capacity,
        discussion: 15,
        stake: 2500,
        fee: capacity === 9 ? 50 : 100,
        turn,
        action,
        value,
      },
    };
  }
  return {
    dispose() {
      controller.abort();

      clear();
    },
    async start() {
      const demos = await localAccounts(capacity);
      return run(
        await Promise.all(
          demos.map(async (p, i) =>
            input(p, 1, i ? "join" : "create", await register(id, p)),
          ),
        ),
      );
    },
    async next(previous: Snapshot, target?: string) {
      const g = previous.game;
      const human = decision(g, mode);
      if (human && target === undefined) throw Error("Waiting for a player");
      const actors =
        g.phase === "closed"
          ? [seats(g)[0]]
          : human
            ? [human]
            : g.phase === "vote" || g.phase === "night"
              ? g.pending.filter((p) => !humanSeats(g, mode).includes(p))
              : g.pending;
      const batch = await Promise.all(
        actors.map(async (p) =>
          input(
            p,
            g.turn,
            ...(await action(
              g,
              p,
              mode,
              g.phase === "vote" && !human ? discussion?.choices[p] : target,
            )),
          ),
        ),
      );
      return run(batch, previous);
    },
  };
}
