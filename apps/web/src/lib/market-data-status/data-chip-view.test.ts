// File: apps/web/src/lib/market-data-status/data-chip-view.test.ts
// Purpose: checks what the DataChip shows for every passdown 2.5 state (Live, Fallback, Delayed,
// Rate-limited, Offline, plus Checking), that ages count up between polls from chop-api's own age, and that
// last-known values are flagged when chop-api cannot be reached.

import { describe, expect, it } from "vitest";
import type { MarketDataStatus } from "@/lib/chop-api/health-response";
import { describeDataChip, formatDataAge } from "./data-chip-view";
import { SERVER_HEALTH_POLL_SNAPSHOT, type HealthPollSnapshot } from "./health-poller";
import { buildHealthBody } from "./health-test-support";

const RECEIVED_AT = 50_000;

function answeredSnapshot(marketData: Partial<MarketDataStatus> = {}): HealthPollSnapshot {
  return {
    phase: "answered",
    lastHealth: buildHealthBody(marketData),
    lastHealthReceivedAtMonotonic: RECEIVED_AT,
    lastHealthReceivedAtEpoch: Date.parse("2026-12-13T14:00:00.000Z"),
    nextAttemptAtMonotonic: RECEIVED_AT + 5_000,
    consecutiveFailureCount: 0,
  };
}

describe("formatDataAge", () => {
  it("uses seconds, then minutes, hours and days", () => {
    expect(formatDataAge(-20)).toBe("0s");
    expect(formatDataAge(999)).toBe("0s");
    expect(formatDataAge(59_999)).toBe("59s");
    expect(formatDataAge(60_000)).toBe("1m");
    expect(formatDataAge(3_600_000)).toBe("1h");
    expect(formatDataAge(26 * 3_600_000)).toBe("1d");
  });
});

describe("describeDataChip", () => {
  it("shows Checking before the first answer", () => {
    const view = describeDataChip(SERVER_HEALTH_POLL_SNAPSHOT, 0);
    expect(view.state).toBe("checking");
    expect(view.label).toBe("Checking");
    expect(view.priceAgeText).toBeNull();
  });

  it("shows Offline and says why when no chop-api address is configured", () => {
    const view = describeDataChip({ ...SERVER_HEALTH_POLL_SNAPSHOT, phase: "not_configured" }, 0);
    expect(view.state).toBe("offline");
    expect(view.description).toBe("The market data service is not set up for this site.");
  });

  it("shows Live with the source and an age that counts up between polls", () => {
    const atAnswer = describeDataChip(answeredSnapshot(), RECEIVED_AT);
    expect(atAnswer.state).toBe("live");
    expect(atAnswer.label).toBe("Live");
    expect(atAnswer.priceAgeText).toBe("1s");
    expect(atAnswer.priceSourceLabel).toBe("Live price stream");
    expect(atAnswer.marketCount).toBe(342);
    expect(atAnswer.isLastKnown).toBe(false);
    expect(atAnswer.description).toBe("Prices are streaming. Last update 1s ago.");

    const threeSecondsLater = describeDataChip(answeredSnapshot(), RECEIVED_AT + 3_000);
    expect(threeSecondsLater.priceAgeText).toBe("4s");
  });

  it("maps chop-api's fallback, delayed and offline states", () => {
    const fallbackView = describeDataChip(
      answeredSnapshot({ state: "fallback", priceSource: "rest", streamConnected: false }),
      RECEIVED_AT,
    );
    expect(fallbackView.label).toBe("Fallback");
    expect(fallbackView.priceSourceLabel).toBe("Market list polling");

    const delayedView = describeDataChip(
      answeredSnapshot({ state: "delayed", priceAgeMilliseconds: 45_000 }),
      RECEIVED_AT,
    );
    expect(delayedView.label).toBe("Delayed");
    expect(delayedView.priceAgeText).toBe("45s");

    const offlineView = describeDataChip(
      answeredSnapshot({
        state: "offline",
        priceSource: null,
        pricesUpdatedAt: null,
        priceAgeMilliseconds: null,
      }),
      RECEIVED_AT,
    );
    expect(offlineView.label).toBe("Offline");
    expect(offlineView.priceAgeText).toBeNull();
    expect(offlineView.pricesUpdatedAtEpoch).toBeNull();
  });

  it("counts down chop-api's own rate limit on its own clock", () => {
    const view = describeDataChip(
      answeredSnapshot({ state: "rate_limited", rateLimitedUntil: "2026-12-13T14:00:12.000Z" }),
      RECEIVED_AT + 2_000,
    );
    expect(view.state).toBe("rate_limited");
    expect(view.description).toBe("Rate-limited, retrying in 10s");
  });

  it("flags last-known values when chop-api cannot be reached", () => {
    const view = describeDataChip(
      {
        ...answeredSnapshot(),
        phase: "unreachable",
        nextAttemptAtMonotonic: RECEIVED_AT + 10_000,
        consecutiveFailureCount: 1,
      },
      RECEIVED_AT + 4_000,
    );
    expect(view.state).toBe("offline");
    expect(view.isLastKnown).toBe(true);
    expect(view.marketCount).toBe(342);
    expect(view.description).toBe("The Chop's data service cannot be reached. Retrying in 6s.");
  });

  it("shows Rate-limited when chop-api throttles this visitor", () => {
    const view = describeDataChip(
      {
        ...SERVER_HEALTH_POLL_SNAPSHOT,
        phase: "throttled",
        nextAttemptAtMonotonic: 30_000,
        consecutiveFailureCount: 1,
      },
      10_000,
    );
    expect(view.state).toBe("rate_limited");
    expect(view.description).toBe("Rate-limited, retrying in 20s");
  });
});
