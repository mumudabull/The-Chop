// File: apps/web/src/lib/chop-index/load-chop-index.ts
// Purpose: server-side entry point for the CHOP Index. Fetches about a year of daily candles for each of
// the seven markets in parallel, scores each market independently (one market failing never blanks the
// others), and returns the snapshot the Board renders. A year of history lets the Snibbu range state and
// streaks settle long before the 30 days the interface shows.

import { CHOP_INDEX_MARKETS, type ChopIndexMarket } from "./chop-index-markets";
import { buildChopIndexSnapshot, type ChopIndexSnapshot } from "./chop-index-snapshot";
import { buildChopMarketReading, type ChopMarketResult } from "./chop-market-reading";
import { SECONDS_PER_DAY, type DailyCandle } from "./daily-candles";
import {
  CandleSourceError,
  fetchPythDailyCandles,
  type FetchImplementation,
} from "./pyth-daily-candles";

/** Days of history requested per market. */
export const CHOP_HISTORY_REQUEST_DAYS = 400;

export type DailyCandleFetcher = (
  market: ChopIndexMarket,
  fromUnixSeconds: number,
  toUnixSeconds: number,
) => Promise<DailyCandle[]>;

export interface LoadChopIndexOptions {
  readonly nowUnixSeconds?: number;
  readonly fetchDailyCandles?: DailyCandleFetcher;
  /** Passed to the default Pyth fetcher. */
  readonly candleSourceBaseUrl?: string;
  /** Pyth Pro API key for the default fetcher. Server-only; never passed to client components. */
  readonly candleSourceApiKey?: string;
  readonly fetchImplementation?: FetchImplementation;
  /** Receives per-market failures for server logs. Never shown to visitors. */
  readonly onMarketError?: (market: ChopIndexMarket, error: unknown) => void;
}

const UNAVAILABLE_SOURCE_REASON = "Price history could not be loaded right now.";
const UNAVAILABLE_DATA_REASON = "The price history failed a data check, so no score is shown.";

export async function loadChopIndex(
  options: LoadChopIndexOptions = {},
): Promise<ChopIndexSnapshot> {
  const nowUnixSeconds = options.nowUnixSeconds ?? Math.floor(Date.now() / 1000);
  const fromUnixSeconds = nowUnixSeconds - CHOP_HISTORY_REQUEST_DAYS * SECONDS_PER_DAY;
  const fetchDailyCandles: DailyCandleFetcher =
    options.fetchDailyCandles ??
    ((market, requestFromUnixSeconds, requestToUnixSeconds) =>
      fetchPythDailyCandles({
        pythSymbol: market.pythSymbol,
        fromUnixSeconds: requestFromUnixSeconds,
        toUnixSeconds: requestToUnixSeconds,
        ...(options.candleSourceBaseUrl !== undefined
          ? { baseUrl: options.candleSourceBaseUrl }
          : {}),
        ...(options.candleSourceApiKey !== undefined ? { apiKey: options.candleSourceApiKey } : {}),
        ...(options.fetchImplementation !== undefined
          ? { fetchImplementation: options.fetchImplementation }
          : {}),
      }));

  const marketResults = await Promise.all(
    CHOP_INDEX_MARKETS.map(async (market): Promise<ChopMarketResult> => {
      try {
        const candles = await fetchDailyCandles(market, fromUnixSeconds, nowUnixSeconds);
        return buildChopMarketReading(market, candles, nowUnixSeconds);
      } catch (marketError: unknown) {
        options.onMarketError?.(market, marketError);
        return {
          status: "unavailable",
          market,
          reason:
            marketError instanceof CandleSourceError
              ? UNAVAILABLE_SOURCE_REASON
              : UNAVAILABLE_DATA_REASON,
        };
      }
    }),
  );
  return buildChopIndexSnapshot(marketResults, nowUnixSeconds);
}
