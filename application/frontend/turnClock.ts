// The chain clock is authoritative. Interpolate between observed heads using
// elapsed time so a laptop clock adjustment cannot expire a turn.
export class TurnClock {
  private head = 0;
  private anchor = 0;
  private observed = 0;
  observe(timestamp: number, monotonic = performance.now()) {
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0)
      throw Error("Invalid server timestamp");
    if (timestamp !== this.head) {
      this.head = timestamp;
      this.anchor = monotonic;
    }
    this.observed = monotonic;
    return this.read(monotonic);
  }
  read(monotonic = performance.now()) {
    const elapsed = Math.max(0, monotonic - this.anchor);
    return {
      now: this.head ? this.head + Math.floor(elapsed / 1000) : 0,
      stale:
        !!this.head && (elapsed >= 45000 || monotonic - this.observed >= 15000),
    };
  }
}
