// Preview only. The Cartesi guest independently settles whole CTSI.
import economy from "./backend/economy.json" with { type: "json" };

export const { maximum, minimum, step, safetyFactor } = economy;
const mode = (capacity: number) =>
  capacity === 9 ? economy.pack : economy.classic;
const bonus = (capacity: number) => mode(capacity).bonusPercent;
export const gasUnits = (capacity: number) => mode(capacity).gasUnits;

export function minimumStake(capacity: number, reserve: number) {
  const margin = bonus(capacity);
  return Math.max(
    minimum,
    Math.ceil((safetyFactor * reserve * 100) / (margin * step)) * step,
  );
}

export function validTerms(capacity: number, stake: number, fee: number) {
  return (
    [6, 9].includes(capacity) &&
    Number.isSafeInteger(stake) &&
    Number.isSafeInteger(fee) &&
    ((stake === 0 && fee === 0) ||
      (fee > 0 &&
        stake >= minimumStake(capacity, fee) &&
        stake <= maximum &&
        stake % step === 0))
  );
}

export function preview(capacity: number, stake: number, cost: number) {
  const host = (stake * economy.hostPercent) / 100;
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
