// File: apps/chop-api/src/market-data/market-data-service.test.ts
// Purpose: tests for MarketDataService with recorded Imperial responses, a scripted /ws/market socket and fake
// timers: refresh cadence (60 s with the stream, 2 s without), stream prices overriding older REST prices, snapshot
// and removal handling, 429 handling, keeping the last list when Imperial returns an empty one, and the freshness
// status that /health reports.

import { ImperialClient, ImperialMarketStream } from "@the-chop/imperial-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config/env.js";
import {
  FIXTURE_CLOCK_START,
  FakeImperial,
  RECORDED_MARKET_SYMBOLS,
  jsonResponse,
  recordedMarketListResponse,
} from "../test-support/fake-imperial.js";
import {
  MarketDataService,
  marketListObservedAt,
  type MarketDataLogger,
} from "./market-data-service.js";

const MARKETS_PATH = "/api/v1/armada/markets";

const silentLogger: MarketDataLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function createService(imperial: FakeImperial, streamEnabled = true): MarketDataService {
  const config = loadConfig({ CHOP_API_MARKET_STREAM_ENABLED: String(streamEnabled) });
  const client = new ImperialClient({
    fetch: imperial.fetch,
    retryPolicy: { maxRetries: 0 },
    now: () => Date.now(),
  });
  return new MarketDataService({
    config: config.marketData,
    marketList: client,
    createStream: streamEnabled
      ? (onEvent) =>
          new ImperialMarketStream({
            connector: imperial.connector,
            onEvent,
            now: () => Date.now(),
          })
      : null,
    logger: silentLogger,
    now: () => Date.now(),
  });
}

/** A ticker frame for BTC observed now, as Imperial pushes about once a second. */
function liveTickerFrame(): unknown {
  return {
    type: "armada_tickers",
    tickers: [
      {
        symbol: "BTC",
        mark_price: 47790,
        daily_price_change_pct: -0.4,
        best_bid: 47789,
        best_ask: 47791,
        observed_at_unix_ms: Date.now(),
      },
    ],
  };
}

/** Advances fake time in steps, pushing ticker frames so the stream stays live. */
async function advanceWithLiveStream(imperial: FakeImperial, milliseconds: number): Promise<void> {
  const step = 5_000;
  for (let elapsed = 0; elapsed < milliseconds; elapsed += step) {
    imperial.pushFrame(liveTickerFrame());
    await vi.advanceTimersByTimeAsync(Math.min(step, milliseconds - elapsed));
  }
}

describe("MarketDataService", () => {
  let imperial: FakeImperial;
  let service: MarketDataService;

  beforeEach(() => {
    vi.useFakeTimers({ now: FIXTURE_CLOCK_START });
    imperial = new FakeImperial(() => Date.now());
  });

  afterEach(() => {
    service.stop();
    vi.useRealTimers();
  });

  it("loads the market list on start and serves REST prices before the stream connects", async () => {
    service = createService(imperial);
    expect(service.isListed("BTC")).toBeNull();

    service.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(imperial.requestsTo(MARKETS_PATH)).toBe(1);
    expect(service.isListed("BTC")).toBe(true);
    expect(service.isListed("DOGEFAKE")).toBe(false);
    expect(service.getMarketViews().map((market) => market.symbol)).toEqual(
      RECORDED_MARKET_SYMBOLS,
    );

    const btc = service.getMarketView("BTC");
    expect(btc?.priceSource).toBe("rest");
    expect(btc?.bestBid).toBeNull();
    expect(btc?.priceObservedAt).toBe("2026-12-13T13:24:26.000Z");

    const status = service.getStatus();
    expect(status.state).toBe("fallback");
    expect(status.priceSource).toBe("rest");
    expect(status.marketCount).toBe(RECORDED_MARKET_SYMBOLS.length);
    expect(status.streamConnected).toBe(false);
  });

  it("overlays newer stream prices and reports live", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();

    const btc = service.getMarketView("BTC");
    expect(btc).toMatchObject({
      markPrice: 47783.5,
      bestBid: 47778.9,
      bestAsk: 47780.7,
      priceSource: "stream",
      priceObservedAt: "2026-12-13T13:24:26.568Z",
    });
    // Funding and limits still come from the market list.
    expect(btc?.fundingRateHourlyPercent).toBeTypeOf("number");

    const status = service.getStatus();
    expect(status.state).toBe("live");
    expect(status.priceSource).toBe("stream");
    expect(status.streamConnected).toBe(true);

    // The reduce-only market is not streamed, so it keeps its REST price.
    expect(service.getMarketView("1000TOSHI")?.priceSource).not.toBe("stream");
  });

  it("refreshes the list every 60 s while the stream is live", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();

    // The first refresh ran before the stream was live, so the next one comes after the 2 s fallback interval.
    await advanceWithLiveStream(imperial, 2_000);
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(2);

    await advanceWithLiveStream(imperial, 59_000);
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(2);
    await advanceWithLiveStream(imperial, 1_000);
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(3);
  });

  it("falls back to 2 s REST polling as soon as the stream drops", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();
    await advanceWithLiveStream(imperial, 2_000);
    const before = imperial.requestsTo(MARKETS_PATH);

    imperial.latestSocket().handlers.onClose(1006, "");
    expect(service.getStatus().streamConnected).toBe(false);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(before + 1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(before + 2);
  });

  it("falls back to REST when the socket stays open but ticker frames stop", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();
    await advanceWithLiveStream(imperial, 2_000);
    const before = imperial.requestsTo(MARKETS_PATH);

    // Only pongs for 20 s: the socket is healthy, prices are not.
    for (let second = 1; second <= 20; second += 1) {
      imperial.pushFrame({ type: "pong" });
      await vi.advanceTimersByTimeAsync(1_000);
    }

    expect(service.getStatus().streamConnected).toBe(false);
    // Quiet limit 15 s, then a fallback poll within the next 1 s check plus 2 s, and every 2 s after.
    expect(imperial.requestsTo(MARKETS_PATH)).toBeGreaterThanOrEqual(before + 2);
  });

  it("polls every 2 s when the stream is disabled", async () => {
    service = createService(imperial, false);
    service.start();
    await vi.advanceTimersByTimeAsync(10_000);

    // t = 0, 2, 4, 6, 8 and 10 s.
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(6);
    expect(imperial.sockets).toHaveLength(0);
  });

  it("replaces stream prices on a new snapshot and drops removed markets", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();
    expect(service.getMarketView("ETH")?.priceSource).toBe("stream");

    imperial.pushFrame({ type: "armada_tickers", tickers: [], removed: ["ETH"] });
    expect(service.getMarketView("ETH")?.priceSource).toBe("rest");

    // Reconnect: the new snapshot only carries BTC, so SOL loses its stream price.
    imperial.latestSocket().handlers.onClose(1006, "");
    await vi.advanceTimersByTimeAsync(1_000);
    imperial.latestSocket().handlers.onOpen();
    imperial.pushFrame({
      type: "armada_tickers",
      tickers: [
        {
          symbol: "BTC",
          mark_price: 47800,
          daily_price_change_pct: -0.4,
          best_bid: 47799,
          best_ask: 47801,
          observed_at_unix_ms: FIXTURE_CLOCK_START + 900,
        },
      ],
    });
    expect(service.getMarketView("BTC")?.markPrice).toBe(47800);
    expect(service.getMarketView("SOL")?.priceSource).toBe("rest");
  });

  it("never lets an older stream observation replace a newer one", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();
    const current = service.getMarketView("BTC");

    imperial.pushFrame({
      type: "armada_tickers",
      tickers: [
        {
          symbol: "BTC",
          mark_price: 1,
          daily_price_change_pct: null,
          best_bid: null,
          best_ask: null,
          observed_at_unix_ms: 1,
        },
      ],
    });

    expect(service.getMarketView("BTC")?.markPrice).toBe(current?.markPrice);
  });

  it("uses the REST price when it is newer than the last stream price", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();
    imperial.latestSocket().handlers.onClose(1006, "");

    // The next poll (at 13:24:30) returns a list Imperial generated at 13:24:29, after the last stream frame.
    imperial.marketsAnswer = async () => {
      const body: unknown = await recordedMarketListResponse().json();
      return jsonResponse(200, body, { "last-modified": "Sun, 13 Dec 2026 13:24:29 GMT" });
    };
    await vi.advanceTimersByTimeAsync(2_000);

    expect(service.getMarketView("BTC")).toMatchObject({
      priceSource: "rest",
      bestBid: null,
      priceObservedAt: "2026-12-13T13:24:29.000Z",
    });
  });

  it("reports rate_limited and waits out Retry-After when Imperial answers 429", async () => {
    imperial.marketsAnswer = () =>
      jsonResponse(
        429,
        { error: "rate_limited", retry_after_seconds: 30 },
        { "retry-after": "30" },
      );
    service = createService(imperial, false);
    service.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(service.getStatus().state).toBe("rate_limited");
    expect(service.getStatus().rateLimitedUntil).not.toBeNull();

    await vi.advanceTimersByTimeAsync(29_000);
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(1);
  });

  it("backs off on repeated failures without exceeding the list interval", async () => {
    imperial.marketsAnswer = () =>
      jsonResponse(503, { error: "Armada leverage limits are unavailable" });
    service = createService(imperial, false);
    service.start();
    // Delays after each failure: 2, 4, 8, 16, 32, 60, 60 s.
    await vi.advanceTimersByTimeAsync(2_000 + 4_000 + 8_000 + 16_000 + 32_000 + 60_000);

    expect(imperial.requestsTo(MARKETS_PATH)).toBe(7);
    expect(service.getStatus().state).toBe("offline");
  });

  it("keeps the previous list when Imperial briefly returns an empty one", async () => {
    service = createService(imperial, false);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.marketsAnswer = () => jsonResponse(200, []);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(imperial.requestsTo(MARKETS_PATH)).toBe(2);
    expect(service.getMarketViews()).toHaveLength(RECORDED_MARKET_SYMBOLS.length);
  });

  it("refreshes the list early once for each streamed symbol the list does not include", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();
    await advanceWithLiveStream(imperial, 15_000);
    const before = imperial.requestsTo(MARKETS_PATH);

    const unlistedTicker = {
      symbol: "PURR",
      mark_price: 1,
      daily_price_change_pct: null,
      best_bid: null,
      best_ask: null,
      observed_at_unix_ms: FIXTURE_CLOCK_START + 15_000,
    };
    imperial.pushFrame({ type: "armada_tickers", tickers: [unlistedTicker] });
    await vi.advanceTimersByTimeAsync(0);
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(before + 1);

    // The recorded list still lacks PURR; repeated frames do not trigger more refreshes.
    for (let second = 1; second <= 20; second += 1) {
      imperial.pushFrame({ type: "armada_tickers", tickers: [unlistedTicker] });
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(imperial.requestsTo(MARKETS_PATH)).toBe(before + 1);
  });

  it("bumps its version when data changes, and only then", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    const afterList = service.version;
    const views = service.getMarketViews();
    expect(service.getMarketViews()).toBe(views);

    imperial.openStreamWithSnapshot();
    expect(service.version).toBeGreaterThan(afterList);
    expect(service.getMarketViews()).not.toBe(views);
  });

  it("stops every timer and the socket", async () => {
    service = createService(imperial);
    service.start();
    await vi.advanceTimersByTimeAsync(0);
    imperial.openStreamWithSnapshot();

    service.stop();

    expect(imperial.latestSocket().closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("marketListObservedAt", () => {
  const fetchedAt = Date.parse("2026-12-13T13:22:30Z");

  it("prefers Last-Modified", () => {
    const headers = new Headers({ "last-modified": "Sun, 13 Dec 2026 13:22:13 GMT", age: "17" });
    expect(marketListObservedAt(headers, fetchedAt)).toBe(Date.parse("2026-12-13T13:22:13Z"));
  });

  it("subtracts Age when Last-Modified is missing", () => {
    expect(marketListObservedAt(new Headers({ age: "17" }), fetchedAt)).toBe(fetchedAt - 17_000);
  });

  it("falls back to the fetch time, and never reports a time after it", () => {
    expect(marketListObservedAt(new Headers(), fetchedAt)).toBe(fetchedAt);
    const future = new Headers({ "last-modified": "Sun, 13 Dec 2026 13:30:00 GMT" });
    expect(marketListObservedAt(future, fetchedAt)).toBe(fetchedAt);
  });
});
