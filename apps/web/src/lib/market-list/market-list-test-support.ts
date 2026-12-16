// File: apps/web/src/lib/market-list/market-list-test-support.ts
// Purpose: TEST SUPPORT ONLY (imported by *.test.ts files, never by app code). Builds chop-api market, price and
// halt bodies in the exact shapes apps/chop-api/src/routes/markets.ts returns, and a fetch stand-in that answers by
// URL path from a mutable script, so the market list poller and halt tracker can be driven step by step.

import type {
  HaltStatus,
  Market,
  MarketDataStatusSummary,
  MarketListResponse,
  PriceListResponse,
} from "./market-list-response";

export const TEST_STATUS: MarketDataStatusSummary = {
  state: "live",
  priceSource: "stream",
  pricesUpdatedAt: "2026-12-13T13:59:59.000Z",
  catalogUpdatedAt: "2026-12-13T13:59:30.000Z",
};

export function buildMarket(symbol: string, overrides: Partial<Market> = {}): Market {
  return {
    symbol,
    marketId: symbol.length,
    category: "crypto",
    displayName: null,
    markPrice: 100,
    dailyPriceChangePercent: 1.5,
    bestBid: 99.9,
    bestAsk: 100.1,
    priceSource: "stream",
    priceObservedAt: "2026-12-13T13:59:59.000Z",
    fundingRateHourlyPercent: 0.0012,
    referenceFundingRateHourlyPercent: 0.0012,
    volume24hUsd: 1000,
    openInterest: 10,
    maxLeverage: 10,
    crossMaxLeverage: 10,
    reduceOnly: false,
    priceDecimals: 2,
    sizeDecimals: 4,
    minOrderUsd: 10,
    minBaseAmount: 0.001,
    listedAt: "2025-01-17T07:21:01.000Z",
    ...overrides,
  };
}

export function buildMarketListBody(
  markets: readonly Market[],
  status: MarketDataStatusSummary = TEST_STATUS,
): MarketListResponse {
  return { status, markets: [...markets] };
}

export function buildPriceListBody(
  markets: readonly Market[],
  status: MarketDataStatusSummary = TEST_STATUS,
): PriceListResponse {
  return {
    status,
    prices: markets.map((market) => ({
      symbol: market.symbol,
      markPrice: market.markPrice,
      dailyPriceChangePercent: market.dailyPriceChangePercent,
      bestBid: market.bestBid,
      bestAsk: market.bestAsk,
      priceSource: market.priceSource,
      priceObservedAt: market.priceObservedAt,
    })),
  };
}

export function buildHalt(symbol: string, overrides: Partial<HaltStatus> = {}): HaltStatus {
  return {
    symbol,
    halted: false,
    planned: false,
    warehoused: false,
    failover: false,
    haltedSince: null,
    observedAt: "2026-12-13T13:59:58.000Z",
    stale: false,
    ...overrides,
  };
}

export function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export type PathAnswer = (path: string) => Response | Promise<Response>;

/**
 * fetch stand-in routed by URL path: `answerFor` is consulted on every call and can be swapped between steps.
 * Records every requested path, and can hold answers back to simulate requests in flight.
 */
export function createRoutedFetch(initialAnswer: PathAnswer) {
  const requestedPaths: string[] = [];
  let answerFor = initialAnswer;
  const fetchImplementation = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    requestedPaths.push(url.pathname);
    const signal = init?.signal;
    return new Promise<Response>((resolve, reject) => {
      if (signal?.aborted === true) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      signal?.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
      Promise.resolve(answerFor(url.pathname)).then(resolve, reject);
    });
  }) as typeof fetch;
  return {
    fetchImplementation,
    requestedPaths,
    setAnswer(nextAnswer: PathAnswer) {
      answerFor = nextAnswer;
    },
  };
}
