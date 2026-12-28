// Apply the same speaking rules in the UI and at the off-chain relay.
export function lastWords(g) {
  if (g.phase !== "check") return [];
  if (g.eliminated_at === "vote") return [g.victim];
  return g.round === 1 ? g.fallen : [];
}
export function canSpeak(g, actor) {
  if (actor === g.moderator || !g.keys[actor] || g.phase === "closed")
    return false;
  if (!g.round) return true;
  if (g.phase === "check") return lastWords(g).includes(actor);
  return g.phase === "vote" && g.alive.includes(actor);
}
export function canWhisper(g, actor, peer) {
  return (
    g.capacity === 9 &&
    g.phase === "night" &&
    g.stage === "hunt" &&
    actor !== g.moderator &&
    peer !== g.moderator &&
    actor !== peer &&
    g.alive.includes(actor) &&
    g.alive.includes(peer)
  );
}
