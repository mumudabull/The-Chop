// File: apps/chop-api/src/routes/markets.test.ts
// Purpose: HTTP-level tests for the market-data routes and the /health freshness block, driven with inject(), a
// scripted Imperial (recorded responses) and a scripted /ws/market socket: list and price bodies, ETag 304s,
// symbol validation, halt answers and their error codes.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config/env.js";
import { buildServer, type ErrorResponse } from "../server.js";
import {
  FIXTURE_CLOCK_START,
  FakeImperial,
  RECORDED_MARKET_SYMBOLS,
  jsonResponse,
} from "../test-support/fake-imperial.js";
import type { HealthResponse } from "./health.js";
import type {
  HaltResponse,
  MarketListResponse,
  MarketResponse,
  PriceListResponse,
} from "./markets.js";

describe("market-data routes", () => {
  let imperial: FakeImperial;
  let server: FastifyInstance;

  async function startServer(environment: Record<string, string> = {}): Promise<void> {
    // chop-api's clock runs from the fixtures' recording time, so freshness states are deterministic.
    const clockOffset = FIXTURE_CLOCK_START - Date.now();
    server = await buildServer(
      loadConfig({ NODE_ENV: "test", CHOP_API_LOG_LEVEL: "silent", ...environment }),
      {
        fetch: imperial.fetch,
        streamConnector: imperial.connector,
        now: () => Date.now() + clockOffset,
      },
    );
    await server.ready();
  }

  async function startWithLoadedMarkets(): Promise<void> {
    await startServer();
    await waitForMarkets();
  }

  beforeEach(() => {
    imperial = new FakeImperial();
  });

  afterEach(async () => {
    await server.close();
  });

  function get(url: string): Promise<LightMyRequestResponse> {
    return server.inject({ method: "GET", url });
  }

  async function waitForMarkets(): Promise<void> {
    const deadline = Date.now() + 2_000;
    for (;;) {
      const body = (await get("/health")).json<HealthResponse>();
      if (body.marketData.marketCount > 0) {
        return;
      }
      if (Date.now() > deadline) {
        throw new Error("market list never loaded");
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  it("answers 503 while the market list is loading", async () => {
    imperial.marketsAnswer = () => new Promise<Response>(() => undefined);
    await startServer();

    const market = await get("/v1/markets/BTC");
    expect(market.statusCode).toBe(503);
    expect(market.json<ErrorResponse>().error.code).toBe("MARKET_DATA_UNAVAILABLE");

    const halt = await get("/v1/markets/BTC/halt");
    expect(halt.statusCode).toBe(503);

    const list = await get("/v1/markets");
    expect(list.statusCode).toBe(200);
    expect(list.json<MarketListResponse>().markets).toEqual([]);
    expect(list.json<MarketListResponse>().status.state).toBe("offline");
  });

  it("serves every listed market with the freshness summary", async () => {
    await startWithLoadedMarkets();

    const response = await get("/v1/markets");
    const statusCode = response.statusCode;
    const body = response.json<MarketListResponse>();

    expect(statusCode).toBe(200);
    expect(body.markets.map((market) => market.symbol)).toEqual(RECORDED_MARKET_SYMBOLS);
    expect(body.status).toEqual({
      state: "fallback",
      priceSource: "rest",
      pricesUpdatedAt: "2026-12-13T13:24:26.000Z",
      catalogUpdatedAt: "2026-12-13T13:24:26.000Z",
    });
    const btc = body.markets.find((market) => market.symbol === "BTC");
    expect(btc).toMatchObject({
      symbol: "BTC",
      marketId: 1,
      category: "crypto",
      displayName: "Bitcoin",
      reduceOnly: false,
      priceSource: "rest",
    });
    expect(body.markets.find((market) => market.symbol === "SPY")?.category).toBe("equities");
    expect(btc?.maxLeverage).toBeGreaterThan(0);
  });

  it("reports stream prices once the stream delivers its snapshot", async () => {
    await startWithLoadedMarkets();
    imperial.openStreamWithSnapshot();

    const body = (await get("/v1/markets/btc")).json<MarketResponse>();
    expect(body.market).toMatchObject({
      symbol: "BTC",
      markPrice: 47783.5,
      bestBid: 47778.9,
      bestAsk: 47780.7,
      priceSource: "stream",
    });
    expect(body.status.priceSource).toBe("stream");
  });

  it("returns 304 for an unchanged list and a new body after the data changes", async () => {
    await startWithLoadedMarkets();

    const first = await server.inject({ method: "GET", url: "/v1/prices" });
    const etag = first.headers.etag;
    expect(typeof etag).toBe("string");
    expect(first.headers["cache-control"]).toBe("no-cache");

    const unchanged = await server.inject({
      method: "GET",
      url: "/v1/prices",
      headers: { "if-none-match": String(etag) },
    });
    expect(unchanged.statusCode).toBe(304);
    expect(unchanged.body).toBe("");

    imperial.openStreamWithSnapshot();
    const changed = await server.inject({
      method: "GET",
      url: "/v1/prices",
      headers: { "if-none-match": String(etag) },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.headers.etag).not.toBe(etag);
    const body = changed.json<PriceListResponse>();
    expect(body.prices.find((price) => price.symbol === "SOL")?.priceSource).toBe("stream");
    expect(Object.keys(body.prices[0] ?? {})).toEqual([
      "symbol",
      "markPrice",
      "dailyPriceChangePercent",
      "bestBid",
      "bestAsk",
      "priceSource",
      "priceObservedAt",
    ]);
  });

  it("filters prices by symbol, ignoring unlisted ones, and validates the list", async () => {
    await startWithLoadedMarkets();

    const filtered = await get("/v1/prices?symbols=btc,ETH,NOPE,BTC");
    expect(filtered.json<PriceListResponse>().prices.map((price) => price.symbol)).toEqual([
      "BTC",
      "ETH",
    ]);

    const invalid = await get("/v1/prices?symbols=BTC,../etc");
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json<ErrorResponse>().error.code).toBe("INVALID_SYMBOL");

    const tooMany = Array.from({ length: 51 }, (_unused, index) => `M${index}`).join(",");
    const rejected = await get(`/v1/prices?symbols=${tooMany}`);
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json<ErrorResponse>().error.code).toBe("TOO_MANY_SYMBOLS");
  });

  it("answers 404 for an unlisted market and 400 for a malformed symbol", async () => {
    await startWithLoadedMarkets();

    const missing = await get("/v1/markets/NOTREAL");
    expect(missing.statusCode).toBe(404);
    expect(missing.json<ErrorResponse>().error.code).toBe("MARKET_NOT_FOUND");

    const malformed = await get("/v1/markets/BTC-PERP");
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json<ErrorResponse>().error.code).toBe("INVALID_SYMBOL");
  });

  it("serves halt status from Imperial, then from the cache", async () => {
    await startWithLoadedMarkets();

    const first = await get("/v1/markets/spy/halt");
    expect(first.statusCode).toBe(200);
    expect(first.json<HaltResponse>().halt).toMatchObject({
      symbol: "SPY",
      halted: false,
      planned: false,
      warehoused: false,
      failover: false,
      haltedSince: null,
      stale: false,
    });

    await get("/v1/markets/SPY/halt");
    expect(imperial.requestsTo("/api/v1/armada/halt")).toBe(1);

    const unknown = await get("/v1/markets/NOTREAL/halt");
    expect(unknown.statusCode).toBe(404);
    expect(imperial.requestsTo("/api/v1/armada/halt")).toBe(1);
  });

  it("answers 503 with Retry-After when Imperial rate-limits a halt lookup", async () => {
    await startWithLoadedMarkets();
    imperial.haltAnswer = () =>
      jsonResponse(
        429,
        { error: "rate_limited", retry_after_seconds: 20 },
        { "retry-after": "20" },
      );

    const response = await server.inject({ method: "GET", url: "/v1/markets/NVDA/halt" });

    expect(response.statusCode).toBe(503);
    expect(response.headers["retry-after"]).toBe("20");
    expect(response.json<ErrorResponse>().error.code).toBe("UPSTREAM_RATE_LIMITED");
  });

  it("reports freshness on /health for the DataChip", async () => {
    await startWithLoadedMarkets();
    imperial.openStreamWithSnapshot();

    const body = (await get("/health")).json<HealthResponse>();

    expect(body.marketData).toMatchObject({
      priceSource: "stream",
      marketCount: RECORDED_MARKET_SYMBOLS.length,
      streamConnected: true,
      catalogUpdatedAt: "2026-12-13T13:24:26.000Z",
      rateLimitedUntil: null,
    });
    expect(body.marketData.state).toBe("live");
    expect(body.marketData.pricesUpdatedAt).toBe("2026-12-13T13:24:26.568Z");
    expect(body.marketData.priceAgeMilliseconds).toBeGreaterThanOrEqual(1_432);
    expect(body.marketData.priceAgeMilliseconds).toBeLessThan(10_000);
  });
});
