export function shortfall(available: bigint, stake: number) {
  const target = BigInt(stake) * 10n ** 18n;
  return available < target ? target - available : 0n;
}
export function funded(
  view: { balances: Record<string, number>; dust: Record<string, string> },
  wallet: string,
  stake: number,
) {
  const whole = view.balances[wallet];
  return (
    Number.isSafeInteger(whole) &&
    whole >= stake &&
    (whole > 0 || BigInt(view.dust?.[wallet] ?? 0) > 0n)
  );
}
type Terms = {
  capacity: number;
  stake: number;
  fee: number;
  discussion: number;
};
export function sameTerms(a: Terms, b: Terms) {
  return (
    a.stake === b.stake &&
    a.fee === b.fee &&
    a.discussion === b.discussion &&
    a.capacity === b.capacity
  );
}
export function matchesReservation(
  expected: Terms & { players: string[] },
  actual: Terms & { roster?: string[] },
) {
  return (
    sameTerms(expected, actual) &&
    expected.players.length === actual.roster?.length &&
    expected.players.every((p, i) => actual.roster?.[i] === p)
  );
}
export function bestRoom<
  T extends Terms & {
    players: string[];
    invited?: string[];
    starting: number;
    expires: number;
  },
>(rooms: T[], terms: Terms, who: string, now: number) {
  return rooms
    .filter(
      (r) =>
        sameTerms(r, terms) &&
        !r.starting &&
        !r.invited?.length &&
        r.expires > now &&
        r.players.length < r.capacity &&
        !r.players.includes(who),
    )
    .sort(
      (a, b) => b.players.length - a.players.length || a.expires - b.expires,
    )[0];
}
export function eligible(roster: string[] | undefined, actor: string) {
  return !roster?.length || roster.includes(actor);
}
