// File: apps/chop-api/src/auth/sign-in-budget.ts
// Purpose: caps how many sign-ins chop-api forwards to Imperial per minute across all visitors. Each sign-in costs
// two unsigned Imperial calls from the server's IP, which share Imperial's per-IP budget with market data; when
// the cap is reached a sign-in is answered "try again in N seconds" instead of risking a 429 for every visitor.

/** Sliding one-minute window over the start times of forwarded sign-ins. */
export class SignInBudget {
  private readonly startTimes: number[] = [];

  constructor(
    private readonly signInsPerMinute: number,
    private readonly now: () => number,
  ) {
    if (!Number.isInteger(signInsPerMinute) || signInsPerMinute < 1) {
      throw new RangeError("signInsPerMinute must be a positive integer");
    }
  }

  /**
   * Takes one slot. Returns null when granted, or the whole seconds until the oldest slot in the window frees up.
   */
  tryTake(): number | null {
    const now = this.now();
    const windowStart = now - 60_000;
    while (this.startTimes.length > 0 && (this.startTimes[0] ?? now) <= windowStart) {
      this.startTimes.shift();
    }
    if (this.startTimes.length < this.signInsPerMinute) {
      this.startTimes.push(now);
      return null;
    }
    const oldest = this.startTimes[0] ?? now;
    return Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
  }
}
