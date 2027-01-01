import { useChinese } from "./Language";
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
        <Icon id="add" /> {zh ? "開始遊戲" : "Start a game"}
      </h2>
      {nameField}
      <label>
        {zh ? "房間名稱" : "Room name"}
        <input
          value={room}
          placeholder="pine-hollow"
          maxLength={32}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <label>
        {zh ? "每席押金" : "Seat deposit"}
        <select value={level} onChange={(e) => tier(+e.target.value)}>
          {[0, 1, 2].map((n) => (
            <option value={n} key={n}>
              {n ? n * minimum + " " + unit : "Free"}
            </option>
          ))}
        </select>
      </label>
      <label>
        {zh ? "人數" : "Table size"}
        <select
          value={capacity}
          onChange={(e) => {
            size(+e.target.value);
            tier(0);
          }}
        >
          <option value="6">{zh ? "經典六人局" : "Classic · Six seats"}</option>
          <option value="9">{zh ? "九人局" : "Pack · Nine seats"}</option>
        </select>
      </label>
      <label>
        {zh ? "投票前討論時間" : "Discussion before voting"}
        <select value={discussion} onChange={(e) => talk(+e.target.value)}>
          {[0, 15, 30, 60].map((s) => (
            <option key={s} value={s}>
              {s
                ? s + (zh ? " 秒" : " seconds")
                : zh
                  ? "立即投票"
                  : "Immediate voting"}
            </option>
          ))}
        </select>
      </label>
      <p>
        {stake
          ? "Each seat · " + stake + " " + unit
          : zh
            ? "免押金"
            : "No deposit required"}
      </p>
      {level > 0 && (
        <>
          <label>
            Gas price · gwei
            <input
              type="number"
              min="0.001"
              step="0.001"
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
        {zh
          ? "預約座位在鏈下進行。全員準備好並開始報名後才需要支付手續費與押金。"
          : "Reserve seats off-chain. No gas or stake until all are ready and registration begins."}
      </p>
      {access}
      <button
        className="quiet"
        disabled={disabled || privateRoom || !!unavailable}
        onClick={quick}
      >
        {zh ? "快速配對" : "Quick match"}
      </button>
      <p>
        {zh
          ? "優先加入人數最多且符合語言、人數、押金、費用與討論時間的房間。沒有合適的房間就新開一間。報名仍需你確認。"
          : "Join the fullest public table with these seats, stake, fee, discussion time and language preference, or open a new one. Registration still needs your approval."}
      </p>
      <button
        disabled={disabled || !validRoster || !room || !!unavailable}
        onClick={create}
      >
        {zh ? "建立房間" : "Create room"}
      </button>
    </article>
  );
}
