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
