// Preview only. The Cartesi guest independently settles whole CTSI.
import pack from "./backend/pack-economy.json" with { type: "json" };

const poolPercent =
  9 * (100 - pack.hostPercent) - 100 - pack.moderatorBonusPercent;
const packMargin = Math.min(
  pack.moderatorBonusPercent,
  Math.floor(poolPercent / 6) - 100,
);
export const gasUnits = (capacity: number) =>
  capacity === 9 ? pack.gasUnits : 2_400_000;

export function minimumStake(capacity: number, reserve: number) {
  const margin = capacity === 9 ? packMargin : 12;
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

// Display the lower share when a split has a whole-token remainder.
export function preview(capacity: number, stake: number, cost: number) {
  const packGame = capacity === 9;
  const percent = (value: number) => (stake * value) / 100;
  const net = (gross: number) => Math.floor(gross) - stake - cost;
  return {
    host: percent(packGame ? pack.hostPercent : 4),
    moderator: net(percent(100 + (packGame ? pack.moderatorBonusPercent : 12))),
    village: net(packGame ? percent(poolPercent) / 6 : percent(116)),
    wolf: net(packGame ? percent(poolPercent) / 2 : percent(176)),
  };
}
