import { createContext, useContext } from "react";

export const demos = Array.from(
  { length: 9 },
  (_, i) => "0x" + String(i + 1).padStart(40, "0"),
);
export const name = (p: string) =>
  demos.includes(p)
    ? "Seat " + (demos.indexOf(p) + 1)
    : p?.slice(0, 6) + "…" + p?.slice(-4);
export const PlayerNames = createContext<Record<string, string>>({});
export function usePlayerName() {
  const roster = useContext(PlayerNames);
  return (p: string) => roster[p] || name(p);
}
