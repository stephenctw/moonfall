export function validInvite(players: unknown, capacity: number) {
  return (
    Array.isArray(players) &&
    (!players.length ||
      (players.length === capacity &&
        new Set(players).size === capacity &&
        players.every(
          (p) => typeof p === "string" && /^0x[0-9a-f]{40}$/.test(p),
        )))
  );
}
export const avatars = ["", "🌙", "🦉", "🌲", "🦊", "🦌", "🐦", "🌻", "🐈"];
export function cleanName(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.normalize("NFKC").trim().replace(/ +/g, " ");
  return text.length <= 20 &&
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N} '.’_-]*$/u.test(text)
    ? text
    : "";
}
export const nameHelp =
  "Enter 1–20 characters. Start with a letter or number. Spaces, apostrophes, periods, hyphens and underscores are allowed.";
export function available(value: string, others: string[]) {
  return !others.some((other) => other.toLowerCase() === value.toLowerCase());
}
export function seatNames(
  players: string[],
  humans: string[],
  names: string[],
) {
  const assigned: Record<string, string> = {};
  const bots = [
    "Rowan",
    "Iris",
    "Ash",
    "Sage",
    "Briar",
    "Elm",
    "Willow",
    "Flint",
    "Fern",
  ].filter((bot) => available(bot, names));
  for (const player of players) {
    const i = humans.indexOf(player);
    assigned[player] = i < 0 ? bots.shift()! : names[i];
  }
  return assigned;
}
