// Both the signing UI and the relay must serialize exactly the same terms.
export function reservationMessage({
  app,
  action,
  id,
  who,
  stake,
  fee,
  revision,
  nickname,
  capacity,
  discussion,
  avatar,
  invited,
  language,
  nonce,
}: {
  app?: string;
  action: string;
  id: string;
  who: string;
  stake: number;
  fee: number;
  revision: string;
  nickname: string;
  capacity: number;
  discussion: number;
  avatar: string;
  invited: string[];
  language: string;
  nonce: string;
}) {
  return [
    "Moonfall waiting room only",
    app?.toLowerCase(),
    action,
    id,
    who,
    stake,
    fee,
    revision,
    nickname,
    capacity,
    discussion,
    avatar,
    invited.join(","),
    ...(language ? [language] : []),
    nonce,
  ].join(" / ");
}
