// File: apps/web/src/lib/chop-index/server-snapshot.ts
// Purpose: the Board's server-only loader. Reads CHOP_CANDLES_BASE_URL (a test or mirror origin; empty
// means Pyth Benchmarks), asks Next.js to cache each candle request for the same 15 minutes the page
// revalidates on, and logs per-market failures to the server log without exposing them to visitors.

import type { ChopIndexSnapshot } from "./chop-index-snapshot";
import { loadChopIndex } from "./load-chop-index";

/** Seconds between refreshes of the CHOP data. Pages that render it must export the same `revalidate`. */
export const CHOP_INDEX_REVALIDATE_SECONDS = 900;

export async function loadChopIndexForPage(): Promise<ChopIndexSnapshot> {
  const configuredBaseUrl = process.env["CHOP_CANDLES_BASE_URL"];
  return loadChopIndex({
    ...(configuredBaseUrl !== undefined && configuredBaseUrl.trim() !== ""
      ? { candleSourceBaseUrl: configuredBaseUrl }
      : {}),
    fetchImplementation: (url, init) =>
      fetch(url, { ...init, next: { revalidate: CHOP_INDEX_REVALIDATE_SECONDS } }),
    onMarketError: (market, marketError) => {
      const detail = marketError instanceof Error ? marketError.message : String(marketError);
      // Server log only (Vercel function logs); the visitor sees the plain per-market reason instead.
      // eslint-disable-next-line no-console -- intentional server-side diagnostic, never reaches the browser
      console.warn(`[chop-index] ${market.symbol}: ${detail}`);
    },
  });
}
