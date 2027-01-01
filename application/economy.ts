// Preview only. The Cartesi guest independently settles whole CTSI.
import pack from "./backend/pack-economy.json" with { type: "json" };

const bonus = (capacity: number) => (capacity === 9 ? pack.bonusPercent : 12);
export const gasUnits = (capacity: number) =>
  capacity === 9 ? pack.gasUnits : 2_400_000;

export function minimumStake(capacity: number, reserve: number) {
  const margin = bonus(capacity);
  return Math.max(2500, Math.ceil((3 * reserve) / margin) * 100);
}

export function validTerms(capacity: number, stake: number, fee: number) {
  return (
    [6, 9].includes(capacity) &&
    Number.isSafeInteger(stake) &&
    Number.isSafeInteger(fee) &&
    ((stake === 0 && fee === 0) ||
      (fee > 0 &&
        stake >= minimumStake(capacity, fee) &&
        stake <= 20000 &&
        stake % 100 === 0))
  );
}

export function preview(capacity: number, stake: number, cost: number) {
  const host = (stake * (capacity === 9 ? pack.hostPercent : 4)) / 100;
  const profit = (stake * bonus(capacity)) / 100;
  const wolves = capacity === 9 ? 2 : 1;
  const loss = (count: number) =>
    -(capacity * host + (capacity - count) * profit) / count - cost;
  return {
    host,
    moderator: profit - cost,
    village: profit - cost,
    wolf: profit - cost,
    losingWolf: loss(wolves),
    losingVillage: loss(capacity - 1 - wolves),
  };
}
