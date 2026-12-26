export function duration(seconds: number) {
  const left = Math.max(0, seconds);
  return Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
}
