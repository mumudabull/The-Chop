// File: apps/web/src/lib/market-list/market-list-poller.test.ts
// Purpose: checks the All markets poller: it loads the full list, then polls prices every 2 s and merges them while
// keeping unchanged rows' identity; refreshes the list every 60 s and early on a new listing; waits while chop-api
// is still loading Imperial's list; keeps last data through failures with backoff; waits out a 429 Retry-After;
// rejects malformed bodies; pauses while the tab is hidden; and does nothing without a chop-api address.

import { describe, expect, it } from "vitest";
import { ManualClock, settlePromises } from "@/lib/market-data-status/health-test-support";
import {
  computeMarketListBackoffMilliseconds,
  createMarketListPoller,
  MARKET_LIST_POLL_TIMING,
  mergePrices,
} from "./market-list-poller";
import {
  buildMarket,
  buildMarketListBody,
  buildPriceListBody,
  createRoutedFetch,
  jsonResponse,
  TEST_STATUS,
  type PathAnswer,
} from "./market-list-test-support";

const BTC = buildMarket("BTC", { markPrice: 47_800 });
const ETH = buildMarket("ETH", { markPrice: 1_475 });
const AAPL = buildMarket("AAPL", { category: "equities", displayName: "Apple" });

function answerWith(
  markets: readonly ReturnType<typeof buildMarket>[],
  prices = markets,
): PathAnswer {
  return (path) =>
    path === "/v1/markets"
      ? jsonResponse(200, buildMarketListBody(markets))
      : jsonResponse(200, buildPriceListBody(prices));
}

function createTestPoller(initialAnswer: PathAnswer, baseUrl: string | null = "http://chop.test") {
  const clock = new ManualClock();
  const routedFetch = createRoutedFetch(initialAnswer);
  const poller = createMarketListPoller({
    baseUrl,
    fetchImplementation: routedFetch.fetchImplementation,
    timers: clock.timers,
    monotonicNow: clock.now,
    epochNow: () => Date.parse("2026-12-13T14:00:00.000Z") + clock.now(),
  });
  return { clock, poller, routedFetch };
}

describe("market list poller", () => {
  it("loads the list sorted by symbol, then polls prices every 2 s", async () => {
    const { clock, poller, routedFetch } = createTestPoller(answerWith([ETH, BTC, AAPL]));
    expect(poller.getSnapshot().phase).toBe("loading");
    poller.start();
    await settlePromises();

    const snapshot = poller.getSnapshot();
    expect(snapshot.phase).toBe("ready");
    expect(snapshot.markets?.map((market) => market.symbol)).toEqual(["AAPL", "BTC", "ETH"]);
    expect(snapshot.status).toEqual(TEST_STATUS);
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets"]);

    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets", "/v1/prices", "/v1/prices"]);
    poller.stop();
  });

  it("merges new prices and keeps unchanged rows and arrays identical", async () => {
    const { clock, poller, routedFetch } = createTestPoller(answerWith([BTC, ETH]));
    poller.start();
    await settlePromises();
    const firstMarkets = poller.getSnapshot().markets;

    // Same prices: the array itself must not change.
    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    expect(poller.getSnapshot().markets).toBe(firstMarkets);

    routedFetch.setAnswer(answerWith([BTC, ETH], [{ ...BTC, markPrice: 47_900 }, ETH]));
    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    const nextMarkets = poller.getSnapshot().markets;
    expect(nextMarkets).not.toBe(firstMarkets);
    expect(nextMarkets?.[0]?.markPrice).toBe(47_900);
    expect(nextMarkets?.[1]).toBe(firstMarkets?.[1]);
    poller.stop();
  });

  it("refreshes the full list every 60 s and early when prices name a new market", async () => {
    const { clock, poller, routedFetch } = createTestPoller(answerWith([BTC, ETH]));
    poller.start();
    await settlePromises();

    const newListing = buildMarket("NEWCOIN");
    routedFetch.setAnswer(answerWith([BTC, ETH, newListing]));
    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    // The price list named NEWCOIN; the next request is the full list.
    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets", "/v1/prices", "/v1/markets"]);
    expect(poller.getSnapshot().markets?.map((market) => market.symbol)).toEqual([
      "BTC",
      "ETH",
      "NEWCOIN",
    ]);

    // Each poll schedules the next only after its answer settles, so step through the minute poll by poll.
    routedFetch.requestedPaths.length = 0;
    const pollsPerRefresh =
      MARKET_LIST_POLL_TIMING.catalogRefreshMilliseconds /
      MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds;
    for (let poll = 0; poll < pollsPerRefresh; poll += 1) {
      clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
      await settlePromises();
    }
    expect(routedFetch.requestedPaths.filter((path) => path === "/v1/markets")).toHaveLength(1);
    expect(routedFetch.requestedPaths).toHaveLength(pollsPerRefresh);
    poller.stop();
  });

  it("waits while chop-api has not loaded Imperial's list yet", async () => {
    const { clock, poller, routedFetch } = createTestPoller(() =>
      jsonResponse(
        200,
        buildMarketListBody([], { ...TEST_STATUS, state: "offline", catalogUpdatedAt: null }),
      ),
    );
    poller.start();
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("loading");
    expect(poller.getSnapshot().markets).toBeNull();

    routedFetch.setAnswer(answerWith([BTC]));
    clock.advance(MARKET_LIST_POLL_TIMING.catalogNotLoadedRetryMilliseconds);
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets", "/v1/markets"]);
    expect(poller.getSnapshot().phase).toBe("ready");
    poller.stop();
  });

  it("keeps the last data through failures and backs off", async () => {
    const { clock, poller, routedFetch } = createTestPoller(answerWith([BTC]));
    poller.start();
    await settlePromises();
    const lastSuccessAtEpoch = poller.getSnapshot().lastSuccessAtEpoch;

    routedFetch.setAnswer(() => jsonResponse(500, { error: { code: "X", message: "x" } }));
    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    let snapshot = poller.getSnapshot();
    expect(snapshot.phase).toBe("unreachable");
    expect(snapshot.markets?.[0]?.symbol).toBe("BTC");
    expect(snapshot.lastSuccessAtEpoch).toBe(lastSuccessAtEpoch);
    expect(clock.pendingDelays()).toEqual([computeMarketListBackoffMilliseconds(1)]);

    clock.advance(computeMarketListBackoffMilliseconds(1));
    await settlePromises();
    snapshot = poller.getSnapshot();
    expect(snapshot.consecutiveFailureCount).toBe(2);
    expect(clock.pendingDelays()).toEqual([computeMarketListBackoffMilliseconds(2)]);

    routedFetch.setAnswer(answerWith([BTC]));
    clock.advance(computeMarketListBackoffMilliseconds(2));
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("ready");
    expect(poller.getSnapshot().consecutiveFailureCount).toBe(0);
    poller.stop();
  });

  it("caps the backoff at 30 s", () => {
    expect(computeMarketListBackoffMilliseconds(1)).toBe(2_000);
    expect(computeMarketListBackoffMilliseconds(3)).toBe(8_000);
    expect(computeMarketListBackoffMilliseconds(20)).toBe(30_000);
  });

  it("waits out a 429 with Retry-After and keeps the last data", async () => {
    const { clock, poller, routedFetch } = createTestPoller(answerWith([BTC]));
    poller.start();
    await settlePromises();

    routedFetch.setAnswer(() =>
      jsonResponse(
        429,
        { error: { code: "RATE_LIMITED", message: "Slow down" } },
        {
          "retry-after": "12",
        },
      ),
    );
    clock.advance(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
    await settlePromises();
    const snapshot = poller.getSnapshot();
    expect(snapshot.phase).toBe("throttled");
    expect(snapshot.markets).not.toBeNull();
    expect(clock.pendingDelays()).toEqual([12_000]);

    // Retry is ignored while the wait runs.
    const requestCount = routedFetch.requestedPaths.length;
    poller.retryNow();
    await settlePromises();
    expect(routedFetch.requestedPaths).toHaveLength(requestCount);
    poller.stop();
  });

  it("treats a malformed body as a failure", async () => {
    const { poller } = createTestPoller(() =>
      jsonResponse(200, { status: TEST_STATUS, markets: [{ symbol: "BTC" }] }),
    );
    poller.start();
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("unreachable");
    expect(poller.getSnapshot().markets).toBeNull();
    poller.stop();
  });

  it("reads an unknown category as null instead of failing the list", async () => {
    const { poller } = createTestPoller(() =>
      jsonResponse(200, {
        status: TEST_STATUS,
        markets: [{ ...BTC, category: "something_new" }],
      }),
    );
    poller.start();
    await settlePromises();
    expect(poller.getSnapshot().markets?.[0]?.category).toBeNull();
    poller.stop();
  });

  it("pauses while the tab is hidden and asks at once when it returns", async () => {
    const { clock, poller, routedFetch } = createTestPoller(answerWith([BTC]));
    poller.start();
    await settlePromises();
    poller.setDocumentVisible(false);
    expect(clock.pendingDelays()).toEqual([]);
    clock.advance(60_000);
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets"]);

    poller.setDocumentVisible(true);
    await settlePromises();
    expect(routedFetch.requestedPaths).toHaveLength(2);
    poller.stop();
  });

  it("fetches nothing without a chop-api address", async () => {
    const { poller, routedFetch } = createTestPoller(answerWith([BTC]), null);
    expect(poller.getSnapshot().phase).toBe("not_configured");
    poller.start();
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual([]);
  });
});

describe("mergePrices", () => {
  it("flags a price list that omits a listed market", () => {
    const result = mergePrices([BTC, ETH], buildPriceListBody([BTC]).prices);
    expect(result.catalogMismatch).toBe(true);
    expect(result.changed).toBe(false);
  });
});
