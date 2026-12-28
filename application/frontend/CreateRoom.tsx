import { gasUnits, minimumStake } from "../economy";
import { StakePreview } from "./StakePreview";
import { useState, type ReactNode } from "react";
import { app, unit } from "../../infrastructure/deployment/deployment";
import { useRegistration } from "../../infrastructure/wallet/useRegistration";
import { Icon } from "./Village";

export function useRoomSettings() {
  const [capacity, size] = useState(6),
    [discussion, talk] = useState(app ? 30 : 0),
    [level, tier] = useState(0),
    [gas, setGas] = useState(1),
    [rate, setRate] = useState(125000),
    [room, edit] = useState("");
  const registration = useRegistration(gas, rate, capacity);
  const { reserve } = registration;
  const fee = level ? reserve : 0;
  const minimum = minimumStake(capacity, reserve);
  const stake = minimum * level;
  const unavailable =
    !!level &&
    (stake > 20000 || registration.unavailable || !Number.isSafeInteger(stake));
  return {
    capacity,
    size,
    discussion,
    talk,
    level,
    tier,
    gas,
    setGas,
    rate,
    setRate,
    room,
    edit,
    registration,
    stake,
    fee,
    minimum,
    unavailable,
  };
}
export function CreateRoom({
  settings,
  nameField,
  disabled,
  quick,
  create,
}: {
  settings: ReturnType<typeof useRoomSettings>;
  nameField: ReactNode;
  disabled: boolean;
  quick: () => void;
  create: () => void;
}) {
  const {
    capacity,
    size,
    discussion,
    talk,
    level,
    tier,
    gas,
    setGas,
    rate,
    setRate,
    room,
    edit,
    registration,
    stake,
    fee,
    minimum,
    unavailable,
  } = settings;
  const { budget } = registration;
  return (
    <article className="create">
      <h2>
        <Icon id="add" /> Start a game
      </h2>
      {nameField}
      <label>
        Room name
        <input
          value={room}
          placeholder="pine-hollow"
          maxLength={32}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <label>
        Seat deposit
        <select value={level} onChange={(e) => tier(+e.target.value)}>
          {[0, 1, 2].map((n) => (
            <option value={n} key={n}>
              {n ? n * minimum + " " + unit : "Free"}
            </option>
          ))}
        </select>
      </label>
      <label>
        Table size
        <select
          value={capacity}
          onChange={(e) => {
            size(+e.target.value);
            tier(0);
          }}
        >
          <option value="6">Classic · Six seats</option>
          <option value="9">Pack · Nine seats</option>
        </select>
      </label>
      <label>
        Discussion before voting
        <select value={discussion} onChange={(e) => talk(+e.target.value)}>
          {[0, 15, 30, 60].map((s) => (
            <option key={s} value={s}>
              {s ? s + " seconds" : "Immediate voting"}
            </option>
          ))}
        </select>
      </label>
      <p>
        {stake ? "Each seat · " + stake + " " + unit : "No deposit required"}
      </p>
      {level > 0 && (
        <>
          <label>
            Gas price · gwei
            <input
              type="number"
              min="0.001"
              step="0.1"
              value={gas}
              onChange={(e) => setGas(+e.target.value)}
            />
          </label>
          <label>
            CTSI per ETH
            <input
              type="number"
              min="1"
              value={rate}
              onChange={(e) => setRate(+e.target.value)}
            />
          </label>
          <p>
            Reserve for {gasUnits(capacity) / 1e6}M gas at {budget.toFixed(3)}{" "}
            gwei · {fee} CTSI per seat
          </p>
          {unavailable ? (
            <p>Fee budget outside test limits. Choose free play.</p>
          ) : (
            <StakePreview capacity={capacity} stake={stake} cost={fee} />
          )}
        </>
      )}
      {discussion > 0 && (
        <p>
          Living players speak in seat order for the first part of discussion.
          The remaining time is open to everyone alive. Choose 60 seconds for
          longer turns.
        </p>
      )}
      <p>
        Reserve seats off-chain. No gas or stake until all are ready and
        registration begins.
      </p>
      <button
        className="quiet"
        disabled={disabled || !!unavailable}
        onClick={quick}
      >
        Quick match
      </button>
      <p>
        Join the fullest public table with these seats, stake, fee and
        discussion time, or open a new one. Registration still needs your
        approval.
      </p>
      <button disabled={disabled || !room || !!unavailable} onClick={create}>
        Create room
      </button>
    </article>
  );
}
