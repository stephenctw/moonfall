// Apply the same speaking rules in the UI and at the off-chain relay.
export function lastWords(g) {
  if (g.phase !== "check") return [];
  if (g.eliminated_at === "vote") return [g.victim];
  return g.round === 1 ? g.fallen : [];
}
// The first two thirds of the initial discussion rotate in living seat order.
// Runoffs and tables without a discussion window remain open.
export function speaker(g, now = Math.floor(Date.now() / 1000)) {
  if (
    g.phase !== "vote" ||
    !g.vote_opens ||
    !g.discussion ||
    g.revotes ||
    !g.alive.length
  )
    return;
  const start = g.vote_opens - g.discussion;
  const seconds = Math.floor((2 * g.discussion) / (3 * g.alive.length));
  if (!seconds) return;
  const index = Math.floor(Math.max(0, now - start) / seconds);
  if (index < g.alive.length)
    return {
      actor: g.alive[index],
      until: start + (index + 1) * seconds,
      next: g.alive[index + 1],
    };
}
// After the audit only table members can discuss the result. Never reopen audio.
export function discussionEnds(g) {
  const stamp = g.result?.time;
  return g.phase === "closed" && g.result?.roles && Number.isSafeInteger(stamp)
    ? stamp + 120
    : 0;
}
export function canText(g, actor, now = Math.floor(Date.now() / 1000)) {
  if (g.phase !== "closed") return canSpeak(g, actor, now);
  return (
    !!g.keys[actor] &&
    actor !== g.moderator &&
    now >= g.result.time &&
    now < discussionEnds(g)
  );
}
export function canSpeak(g, actor, now) {
  if (actor === g.moderator || !g.keys[actor] || g.phase === "closed")
    return false;
  if (!g.round) return true;
  if (g.phase === "check") return lastWords(g).includes(actor);
  const current = speaker(g, now);
  return (
    g.phase === "vote" &&
    g.alive.includes(actor) &&
    (!current || current.actor === actor)
  );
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
