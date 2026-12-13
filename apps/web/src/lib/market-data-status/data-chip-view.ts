// File: apps/web/src/lib/market-data-status/data-chip-view.ts
// Purpose: turns the health poller's snapshot into what the DataChip shows: one of the passdown 2.5 states
// (Live, Fallback, Delayed, Rate-limited, Offline, plus Checking before the first answer), the age of the
// newest price, the price source, and a plain sentence for the tooltip, footer and Transparency page. Pure,
// so every state and age is unit-tested.

import type { MarketDataState, PriceSource } from "@/lib/chop-api/health-response";
import { DATA_CHIP_COPY, RATE_LIMIT_COPY } from "@/lib/interface-copy";
import type { HealthPollSnapshot } from "./health-poller";

/** The chip's visual state: chop-api's five states plus Checking before anything is known. */
export type DataChipState = MarketDataState | "checking";

export interface DataChipView {
  readonly state: DataChipState;
  /** Short state name for the chip, for example "Live". */
  readonly label: string;
  /** Age of the newest price, for example "3s", or null when no price time is known. */
  readonly priceAgeText: string | null;
  /** One sentence describing the state, for the tooltip, footer and Transparency page. */
  readonly description: string;
  readonly priceSource: PriceSource | null;
  readonly priceSourceLabel: string | null;
  /** Epoch milliseconds of the newest price (Imperial's clock), or null. */
  readonly pricesUpdatedAtEpoch: number | null;
  /** Epoch milliseconds of the last market list refresh, or null. */
  readonly catalogUpdatedAtEpoch: number | null;
  readonly marketCount: number | null;
  readonly isStreamConnected: boolean | null;
  /**
   * True when the values come from an earlier answer because the latest request failed, so the UI can
   * add an "as of" time instead of presenting them as current.
   */
  readonly isLastKnown: boolean;
  /** Epoch milliseconds when the shown answer arrived, for "as of" labels. */
  readonly answeredAtEpoch: number | null;
}

/** Formats an age in milliseconds compactly: "4s", "2m", "3h", "2d". Negative ages are treated as zero. */
export function formatDataAge(ageMilliseconds: number): string {
  const totalSeconds = Math.floor(Math.max(0, ageMilliseconds) / 1000);
  if (totalSeconds < 60) {
    return `${String(totalSeconds)}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${String(totalMinutes)}m`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    return `${String(totalHours)}h`;
  }
  return `${String(Math.floor(totalHours / 24))}d`;
}

function parseEpoch(isoTimestamp: string | null): number | null {
  if (isoTimestamp === null) {
    return null;
  }
  const epochMilliseconds = Date.parse(isoTimestamp);
  return Number.isNaN(epochMilliseconds) ? null : epochMilliseconds;
}

/** Seconds until a monotonic deadline, never below zero. */
function secondsUntil(deadlineMonotonic: number | null, monotonicNow: number): number | null {
  if (deadlineMonotonic === null) {
    return null;
  }
  return Math.max(0, (deadlineMonotonic - monotonicNow) / 1000);
}

const EMPTY_DETAILS = {
  priceAgeText: null,
  priceSource: null,
  priceSourceLabel: null,
  pricesUpdatedAtEpoch: null,
  catalogUpdatedAtEpoch: null,
  marketCount: null,
  isStreamConnected: null,
  isLastKnown: false,
  answeredAtEpoch: null,
} as const;

/**
 * Builds the chip view for the given monotonic time. Ages advance between polls by adding the time since
 * the answer arrived to chop-api's own age, so the viewer's wall clock never affects them.
 */
export function describeDataChip(snapshot: HealthPollSnapshot, monotonicNow: number): DataChipView {
  if (snapshot.phase === "not_configured") {
    return {
      ...EMPTY_DETAILS,
      state: "offline",
      label: DATA_CHIP_COPY.stateLabels.offline,
      description: DATA_CHIP_COPY.notConfigured,
    };
  }

  const lastHealth = snapshot.lastHealth;
  if (lastHealth === null || snapshot.lastHealthReceivedAtMonotonic === null) {
    switch (snapshot.phase) {
      case "unreachable":
        return {
          ...EMPTY_DETAILS,
          state: "offline",
          label: DATA_CHIP_COPY.stateLabels.offline,
          description: `${DATA_CHIP_COPY.serviceUnreachable} ${DATA_CHIP_COPY.retryingIn(
            secondsUntil(snapshot.nextAttemptAtMonotonic, monotonicNow) ?? 0,
          )}`,
        };
      case "throttled":
        return {
          ...EMPTY_DETAILS,
          state: "rate_limited",
          label: DATA_CHIP_COPY.stateLabels.rate_limited,
          description: RATE_LIMIT_COPY.retryingIn(
            secondsUntil(snapshot.nextAttemptAtMonotonic, monotonicNow) ?? 0,
          ),
        };
      case "checking":
      case "answered":
        return {
          ...EMPTY_DETAILS,
          state: "checking",
          label: DATA_CHIP_COPY.stateLabels.checking,
          description: DATA_CHIP_COPY.checking,
        };
    }
  }

  const marketData = lastHealth.marketData;
  const elapsedSinceAnswerMilliseconds = Math.max(
    0,
    monotonicNow - snapshot.lastHealthReceivedAtMonotonic,
  );
  const priceAgeMilliseconds =
    marketData.priceAgeMilliseconds === null
      ? null
      : marketData.priceAgeMilliseconds + elapsedSinceAnswerMilliseconds;
  const priceAgeText = priceAgeMilliseconds === null ? null : formatDataAge(priceAgeMilliseconds);
  const details = {
    priceAgeText,
    priceSource: marketData.priceSource,
    priceSourceLabel:
      marketData.priceSource === null ? null : DATA_CHIP_COPY.sourceLabels[marketData.priceSource],
    pricesUpdatedAtEpoch: parseEpoch(marketData.pricesUpdatedAt),
    catalogUpdatedAtEpoch: parseEpoch(marketData.catalogUpdatedAt),
    marketCount: marketData.marketCount,
    isStreamConnected: marketData.streamConnected,
    isLastKnown: snapshot.phase !== "answered",
    answeredAtEpoch: snapshot.lastHealthReceivedAtEpoch,
  };

  // Our own request to chop-api is failing or throttled: the last answer is shown as last-known values.
  if (snapshot.phase === "unreachable") {
    return {
      ...details,
      state: "offline",
      label: DATA_CHIP_COPY.stateLabels.offline,
      description: `${DATA_CHIP_COPY.serviceUnreachable} ${DATA_CHIP_COPY.retryingIn(
        secondsUntil(snapshot.nextAttemptAtMonotonic, monotonicNow) ?? 0,
      )}`,
    };
  }
  if (snapshot.phase === "throttled") {
    return {
      ...details,
      state: "rate_limited",
      label: DATA_CHIP_COPY.stateLabels.rate_limited,
      description: RATE_LIMIT_COPY.retryingIn(
        secondsUntil(snapshot.nextAttemptAtMonotonic, monotonicNow) ?? 0,
      ),
    };
  }

  const ageForCopy = priceAgeText ?? formatDataAge(0);
  switch (marketData.state) {
    case "live":
      return {
        ...details,
        state: "live",
        label: DATA_CHIP_COPY.stateLabels.live,
        description: DATA_CHIP_COPY.live(ageForCopy),
      };
    case "fallback":
      return {
        ...details,
        state: "fallback",
        label: DATA_CHIP_COPY.stateLabels.fallback,
        description: DATA_CHIP_COPY.fallback(ageForCopy),
      };
    case "delayed":
      return {
        ...details,
        state: "delayed",
        label: DATA_CHIP_COPY.stateLabels.delayed,
        description: DATA_CHIP_COPY.delayed(ageForCopy),
      };
    case "rate_limited": {
      // chop-api's rateLimitedUntil is on its own clock, so compare it with its own timestamp, then subtract
      // the time since the answer arrived.
      const rateLimitedUntilEpoch = parseEpoch(marketData.rateLimitedUntil);
      const answerTimestampEpoch = parseEpoch(lastHealth.timestamp);
      const remainingMilliseconds =
        rateLimitedUntilEpoch === null || answerTimestampEpoch === null
          ? null
          : rateLimitedUntilEpoch - answerTimestampEpoch - elapsedSinceAnswerMilliseconds;
      return {
        ...details,
        state: "rate_limited",
        label: DATA_CHIP_COPY.stateLabels.rate_limited,
        description:
          remainingMilliseconds === null || remainingMilliseconds <= 0
            ? DATA_CHIP_COPY.rateLimitedWithoutWait
            : RATE_LIMIT_COPY.retryingIn(remainingMilliseconds / 1000),
      };
    }
    case "offline":
      return {
        ...details,
        state: "offline",
        label: DATA_CHIP_COPY.stateLabels.offline,
        description: DATA_CHIP_COPY.offline,
      };
  }
}
