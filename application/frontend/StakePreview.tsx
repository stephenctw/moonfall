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
      Moderator {result.moderator}, winning village {result.village}, winning
      wolf {result.wolf} {unit}.
      {capacity === 9 &&
        " The winning team shares the remaining pot, including fallen teammates. Losing players forfeit their stake. Whole-token remainders follow registration order."}{" "}
      Missing a deadline can cost your full deposit.
      {stake < minimumStake(capacity, cost) && (
        <strong> This room is below the current fee margin.</strong>
      )}
    </p>
  );
}
