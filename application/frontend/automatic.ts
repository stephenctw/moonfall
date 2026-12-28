import { resolvePack } from "./pack";
import { draw, deal, victoryCheck, reveal, huntOrder } from "./crypto";
import { type Game } from "./model";
export const labels = {
  draw: "draw opening",
  deal: "role assignment",
  confirm: "role confirmation",
  kill: "night resolution",
  check: "victory check",
  audit: "final audit",
};
export type Automatic = keyof typeof labels;

export async function automaticPayload(
  g: Game,
  who: string,
  action: Automatic,
) {
  switch (action) {
    case "draw":
      return draw(g, who);
    case "confirm":
      return undefined;
  }
  if (!who || who !== g.moderator) throw Error("Moderator required");
  switch (action) {
    case "deal":
      return deal(g);
    case "kill": {
      if (g.capacity === 9) return resolvePack(g);
      const order = await huntOrder(g);
      if (
        !order ||
        !g.alive.includes(order.target) ||
        order.target === order.wolf
      )
        throw Error("Invalid wolf order. Wait for timeout review.");
      return order.target;
    }
    case "check":
      return victoryCheck(g);
    case "audit":
      if (g.phase !== "audit") throw Error("Waiting for the audit phase");
      return reveal(g, who);
  }
}
