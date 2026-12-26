export const demos = Array.from(
  { length: 6 },
  (_, i) => "0x" + String(i + 1).padStart(40, "0"),
);
export const name = (p: string) =>
  ["Rowan", "Iris", "Ash", "Sage", "Briar", "Elm"][demos.indexOf(p)] ||
  p?.slice(0, 6) + "…" + p?.slice(-4);
