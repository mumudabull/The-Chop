// File: apps/chop-api/src/market-data/data-status.ts
// Purpose: decides the market-data state the front end shows on its DataChip (Live, Fallback, Delayed,
// Rate-limited, Offline) from how old chop-api's newest price is and where it came from. Kept pure so the
// thresholds are tested on their own and every route reports the same answer.

/** The DataChip states from the UX passdown v2 component inventory, in chop-api's wire spelling. */
export type MarketDataState = "live" | "fallback" | "delayed" | "rate_limited" | "offline";

/** Where a price came from: Imperial's /ws/market stream, or the REST market list. */
export type PriceSource = "stream" | "rest";

export interface MarketDataStateInputs {
  /** chop-api's clock, Unix milliseconds. */
  readonly now: number;
  /** The stream is open, has delivered its snapshot, and has sent a frame recently. */
  readonly streamLive: boolean;
  /** Newest price observation time across all markets (Imperial's clock), or null before any price arrived. */
  readonly newestPriceObservedAt: number | null;
  /** Set while Imperial's 429 penalty is in force for chop-api's unsigned requests. */
  readonly rateLimitedUntil: number | null;
}

/**
 * Age limits, in milliseconds.
 *
 * - live: the stream pushes at most once a second per market and something moves every second across 300+
 *   markets, so 10 s without a newer price means the stream is not delivering.
 * - fallback: GET /armada/markets is served through Imperial's CDN with `max-age=5, stale-while-revalidate=15`
 *   (observed 2026-12-13), so a REST price can legitimately be up to about 20 s old.
 * - offline: past two minutes the prices are too old to show as current at all.
 */
export const DATA_STATE_THRESHOLDS = {
  liveMaxAgeMilliseconds: 10_000,
  fallbackMaxAgeMilliseconds: 25_000,
  offlineAfterMilliseconds: 120_000,
} as const;

/** Age of an observation, never negative (Imperial's clock may run slightly ahead of chop-api's). */
export function observationAge(now: number, observedAt: number): number {
  return Math.max(0, now - observedAt);
}

export function computeMarketDataState(inputs: MarketDataStateInputs): MarketDataState {
  const rateLimited = inputs.rateLimitedUntil !== null && inputs.rateLimitedUntil > inputs.now;

  if (inputs.newestPriceObservedAt === null) {
    return rateLimited ? "rate_limited" : "offline";
  }
  const age = observationAge(inputs.now, inputs.newestPriceObservedAt);
  if (age > DATA_STATE_THRESHOLDS.offlineAfterMilliseconds) {
    return rateLimited ? "rate_limited" : "offline";
  }
  if (inputs.streamLive && age <= DATA_STATE_THRESHOLDS.liveMaxAgeMilliseconds) {
    return "live";
  }
  if (rateLimited) {
    return "rate_limited";
  }
  if (!inputs.streamLive && age <= DATA_STATE_THRESHOLDS.fallbackMaxAgeMilliseconds) {
    return "fallback";
  }
  return "delayed";
}
