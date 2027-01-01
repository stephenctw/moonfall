import type { Game } from "./model";

// Voting is public. Pack night targets depend on private reports in packChoices.
export function turnTargets(g: Game, who: string, role: string, now: number) {
  if (
    !who ||
    now >= g.deadline ||
    now < g.vote_opens ||
    !g.pending.includes(who)
  )
    return [];
  if (g.phase === "vote") return g.candidates;
  if (g.phase === "night" && g.capacity === 6 && role === "W")
    return g.alive.filter((p) => p !== who);
  return [];
}
