import { translate } from "./messages";
import { useChinese } from "./Language";
import { gasUnits, minimumStake, maximum } from "../economy";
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
    (stake > maximum ||
      registration.unavailable ||
      !Number.isSafeInteger(stake));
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
  access,
  privateRoom,
  validRoster,
  disabled,
  quick,
  create,
}: {
  settings: ReturnType<typeof useRoomSettings>;
  nameField: ReactNode;
  access: ReactNode;
  privateRoom: boolean;
  validRoster: boolean;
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
  const zh = useChinese();
  const { budget } = registration;
  return (
    <article className="create">
      <h2>
        <Icon id="add" /> {translate(zh, "Start a game")}
      </h2>
      {nameField}
      <label>
        {translate(zh, "Room name")}
        <input
          value={room}
          placeholder="pine-hollow"
          maxLength={32}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <label>
        {translate(zh, "Seat deposit")}
        <select value={level} onChange={(e) => tier(+e.target.value)}>
          {[0, 1, 2].map((n) => (
            <option value={n} key={n}>
              {n ? n * minimum + " " + unit : "Free"}
            </option>
          ))}
        </select>
      </label>
      <label>
        {translate(zh, "Table size")}
        <select
          value={capacity}
          onChange={(e) => {
            size(+e.target.value);
            tier(0);
          }}
        >
          <option value="6">{translate(zh, "Classic · Six seats")}</option>
          <option value="9">{translate(zh, "Pack · Nine seats")}</option>
        </select>
      </label>
      <label>
        {translate(zh, "Discussion before voting")}
        <select value={discussion} onChange={(e) => talk(+e.target.value)}>
          {[0, 15, 30, 60].map((s) => (
            <option key={s} value={s}>
              {s
                ? s + translate(zh, " seconds")
                : translate(zh, "Immediate voting")}
            </option>
          ))}
        </select>
      </label>
      <p>
        {stake
          ? translate(zh, "Each seat · ") + stake + " " + unit
          : translate(zh, "No deposit required")}
      </p>
      {level > 0 && (
        <>
          <label>
            {translate(zh, "Gas price · gwei")}
            <input
              type="number"
              min="0.001"
              step="0.001"
              value={gas}
              onChange={(e) => setGas(+e.target.value)}
            />
          </label>
          <label>
            {translate(zh, "CTSI per ETH")}
            <input
              type="number"
              min="1"
              value={rate}
              onChange={(e) => setRate(+e.target.value)}
            />
          </label>
          <p>
            {zh
              ? `每席以 ${budget.toFixed(3)} gwei 預留 ${gasUnits(capacity) / 1e6}M gas，約 ${fee} CTSI`
              : `Reserve for ${gasUnits(capacity) / 1e6}M gas at ${budget.toFixed(3)} gwei · ${fee} CTSI per seat`}
          </p>
          {unavailable ? (
            <p role="alert">
              {stake > maximum
                ? zh
                  ? `所選押金 ${stake} CTSI 超過上限 ${maximum}。目前最低押金為 ${settings.minimum}。請等待交易費下降或選擇免費對局。`
                  : `Selected stake ${stake} CTSI exceeds the ${maximum} limit. Minimum at this gas quote is ${settings.minimum}. Wait for lower fees or choose free play.`
                : translate(zh, "Gas quote or node status unavailable.")}
            </p>
          ) : (
            <StakePreview capacity={capacity} stake={stake} cost={fee} />
          )}
        </>
      )}
      {discussion > 0 && (
        <p>
          {translate(
            zh,
            "Living players speak in seat order for the first part of discussion. The remaining time is open to everyone alive. Choose 60 seconds for longer turns.",
          )}
        </p>
      )}
      <p>
        {translate(
          zh,
          "Reserve seats off-chain. No gas or stake until all are ready and registration begins.",
        )}
      </p>
      {access}
      <button
        className="quiet"
        disabled={disabled || privateRoom || !!unavailable}
        onClick={quick}
      >
        {translate(zh, "Quick match")}
      </button>
      <p>
        {translate(
          zh,
          "Join the fullest public table with these seats, stake, fee, discussion time and language preference, or open a new one. Registration still needs your approval.",
        )}
      </p>
      <button
        disabled={disabled || !validRoster || !room || !!unavailable}
        onClick={create}
      >
        {translate(zh, "Create room")}
      </button>
    </article>
  );
}
