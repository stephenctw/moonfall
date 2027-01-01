import { useChinese } from "./Language";
import { preview, minimumStake } from "../economy";
import { unit } from "../../infrastructure/deployment/deployment";

export function StakePreview({
  capacity,
  stake,
  cost,
}: {
  capacity: number;
  stake: number;
  cost: number;
}) {
  const result = preview(capacity, stake, cost);
  const zh = useChinese();
  if (zh)
    return (
      <p>
        滿員後每席平台費 {result.host} {unit}。每席預估交易費 {cost} {unit}
        ，實際費用可能不同。扣除費用後，主持人及獲勝方（含已出局者）每人預計淨得{" "}
        {result.moderator}，落敗好人 {result.losingVillage}，落敗狼人{" "}
        {result.losingWolf} {unit}。超時可能失去全部押金。
        {stake < minimumStake(capacity, cost) && (
          <strong>此房間押金未達目前交易費安全門檻。</strong>
        )}
      </p>
    );
  return (
    <p>
      Host fee · {result.host} {unit} per seat once the room fills. Estimated
      gas · {cost} {unit} per seat. Actual costs can vary. Estimated net ·
      Moderator or winning player (including fallen teammates){" "}
      {result.moderator}, losing village {result.losingVillage}, losing wolf{" "}
      {result.losingWolf} {unit}. Missing a deadline can cost your full deposit.
      {stake < minimumStake(capacity, cost) && (
        <strong> This room is below the current fee margin.</strong>
      )}
    </p>
  );
}
