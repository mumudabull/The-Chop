// File: apps/chop-api/src/market-data/data-status.test.ts
// Purpose: unit tests for the DataChip state rules: live, fallback, delayed, rate-limited and offline, at and
// around each age threshold.

import { describe, expect, it } from "vitest";
import { DATA_STATE_THRESHOLDS, computeMarketDataState, observationAge } from "./data-status.js";

const NOW = 1_800_000_000_000;

describe("computeMarketDataState", () => {
  it("is offline before any price has arrived", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: false,
        newestPriceObservedAt: null,
        rateLimitedUntil: null,
      }),
    ).toBe("offline");
  });

  it("is live while the stream delivers fresh prices", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: true,
        newestPriceObservedAt: NOW - DATA_STATE_THRESHOLDS.liveMaxAgeMilliseconds,
        rateLimitedUntil: null,
      }),
    ).toBe("live");
  });

  it("is delayed when the stream is up but its newest price is too old", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: true,
        newestPriceObservedAt: NOW - DATA_STATE_THRESHOLDS.liveMaxAgeMilliseconds - 1,
        rateLimitedUntil: null,
      }),
    ).toBe("delayed");
  });

  it("is fallback while REST polling keeps prices fresh without the stream", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: false,
        newestPriceObservedAt: NOW - DATA_STATE_THRESHOLDS.fallbackMaxAgeMilliseconds,
        rateLimitedUntil: null,
      }),
    ).toBe("fallback");
  });

  it("is delayed when REST prices age past the fallback limit", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: false,
        newestPriceObservedAt: NOW - DATA_STATE_THRESHOLDS.fallbackMaxAgeMilliseconds - 1,
        rateLimitedUntil: null,
      }),
    ).toBe("delayed");
  });

  it("is offline when prices are older than the offline limit", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: true,
        newestPriceObservedAt: NOW - DATA_STATE_THRESHOLDS.offlineAfterMilliseconds - 1,
        rateLimitedUntil: null,
      }),
    ).toBe("offline");
  });

  it("is rate_limited while Imperial's 429 penalty holds and the stream is not covering prices", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: false,
        newestPriceObservedAt: NOW - 1_000,
        rateLimitedUntil: NOW + 5_000,
      }),
    ).toBe("rate_limited");
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: false,
        newestPriceObservedAt: null,
        rateLimitedUntil: NOW + 5_000,
      }),
    ).toBe("rate_limited");
  });

  it("stays live during a REST 429 when the stream still delivers (the stream is outside the limit)", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: true,
        newestPriceObservedAt: NOW - 500,
        rateLimitedUntil: NOW + 5_000,
      }),
    ).toBe("live");
  });

  it("ignores an expired rate-limit penalty", () => {
    expect(
      computeMarketDataState({
        now: NOW,
        streamLive: false,
        newestPriceObservedAt: NOW - 1_000,
        rateLimitedUntil: NOW - 1,
      }),
    ).toBe("fallback");
  });
});

describe("observationAge", () => {
  it("never goes negative when Imperial's clock is ahead", () => {
    expect(observationAge(NOW, NOW + 250)).toBe(0);
    expect(observationAge(NOW, NOW - 250)).toBe(250);
  });
});
