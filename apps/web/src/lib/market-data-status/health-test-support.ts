// File: apps/web/src/lib/market-data-status/health-test-support.ts
// Purpose: TEST SUPPORT ONLY (imported by *.test.ts files, never by app code). Builds chop-api /health bodies
// in the exact shape apps/chop-api/src/routes/health.ts returns, and a manual clock and timer queue so the
// health poller can be driven step by step without real time passing.

import type { HealthResponse, MarketDataStatus } from "@/lib/chop-api/health-response";
import type { HealthPollerTimers } from "./health-poller";

/** Fixed server time used by health bodies in tests. */
export const TEST_SERVER_TIMESTAMP = "2026-12-13T14:00:00.000Z";

export function buildHealthBody(
  marketDataOverrides: Partial<MarketDataStatus> = {},
): HealthResponse {
  return {
    status: "ok",
    service: "chop-api",
    uptimeSeconds: 120,
    timestamp: TEST_SERVER_TIMESTAMP,
    marketData: {
      state: "live",
      priceSource: "stream",
      pricesUpdatedAt: "2026-12-13T13:59:59.000Z",
      priceAgeMilliseconds: 1000,
      catalogUpdatedAt: "2026-12-13T13:59:30.000Z",
      catalogAgeMilliseconds: 30_000,
      marketCount: 342,
      streamConnected: true,
      rateLimitedUntil: null,
      ...marketDataOverrides,
    },
  };
}

interface ScheduledTimer {
  readonly handle: number;
  readonly dueAt: number;
  readonly callback: () => void;
}

/** A manual monotonic clock with a timer queue; advance() fires due timers in order. */
export class ManualClock {
  private currentTime = 1_000;
  private nextHandle = 1;
  private scheduledTimers: ScheduledTimer[] = [];

  readonly now = (): number => this.currentTime;

  readonly timers: HealthPollerTimers = {
    setTimeout: (callback, delayMilliseconds) => {
      const handle = this.nextHandle;
      this.nextHandle += 1;
      this.scheduledTimers.push({ handle, dueAt: this.currentTime + delayMilliseconds, callback });
      return handle;
    },
    clearTimeout: (handle) => {
      this.scheduledTimers = this.scheduledTimers.filter((timer) => timer.handle !== handle);
    },
  };

  /** Delays of the timers still pending, relative to now, sorted ascending. */
  pendingDelays(): number[] {
    return this.scheduledTimers
      .map((timer) => timer.dueAt - this.currentTime)
      .sort((first, second) => first - second);
  }

  /** Moves time forward, firing every timer that falls due on the way. */
  advance(milliseconds: number): void {
    const targetTime = this.currentTime + milliseconds;
    for (;;) {
      const dueTimers = this.scheduledTimers
        .filter((timer) => timer.dueAt <= targetTime)
        .sort((first, second) => first.dueAt - second.dueAt);
      const nextTimer = dueTimers[0];
      if (nextTimer === undefined) {
        break;
      }
      this.scheduledTimers = this.scheduledTimers.filter((timer) => timer !== nextTimer);
      this.currentTime = nextTimer.dueAt;
      nextTimer.callback();
    }
    this.currentTime = targetTime;
  }
}

/** Lets pending promise chains (fetch, response.json) settle. */
export async function settlePromises(): Promise<void> {
  for (let round = 0; round < 5; round += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
}
