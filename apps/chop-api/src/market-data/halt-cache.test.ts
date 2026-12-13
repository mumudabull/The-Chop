// File: apps/chop-api/src/market-data/halt-cache.test.ts
// Purpose: tests for HaltCache with recorded Imperial halt responses: the 5 s reuse window, one shared Imperial
// call for concurrent lookups, no Imperial call for unknown symbols, the per-minute budget with stale answers,
// and the mapping of Imperial's 400 "Market not listed", 429 and 5xx answers.

import { ImperialClient } from "@the-chop/imperial-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_CLOCK_START, FakeImperial, jsonResponse } from "../test-support/fake-imperial.js";
import { HaltCache } from "./halt-cache.js";
import type { MarketDataLogger } from "./market-data-service.js";

const HALT_PATH = "/api/v1/armada/halt";
const LISTED = new Set(["BTC", "ETH", "SOL", "SPY", "QQQ", "NVDA", "TSLA"]);

const silentLogger: MarketDataLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function createCache(
  imperial: FakeImperial,
  options: { perMinute?: number; listed?: boolean | null } = {},
): HaltCache {
  const client = new ImperialClient({
    fetch: imperial.fetch,
    retryPolicy: { maxRetries: 0 },
    now: () => Date.now(),
  });
  return new HaltCache({
    source: client,
    isListed: (symbol) => (options.listed === null ? null : LISTED.has(symbol)),
    ttlMilliseconds: 5_000,
    upstreamRequestsPerMinute: options.perMinute ?? 240,
    logger: silentLogger,
    now: () => Date.now(),
  });
}

describe("HaltCache", () => {
  let imperial: FakeImperial;

  beforeEach(() => {
    vi.useFakeTimers({ now: FIXTURE_CLOCK_START });
    imperial = new FakeImperial(() => Date.now());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns Imperial's halt status and reuses it for 5 s", async () => {
    const cache = createCache(imperial);

    const first = await cache.lookup("BTC");
    expect(first).toEqual({
      kind: "found",
      halt: {
        symbol: "BTC",
        halted: false,
        planned: false,
        warehoused: false,
        failover: false,
        haltedSince: null,
        observedAt: "2026-12-13T13:24:28.000Z",
        stale: false,
      },
    });
    expect(imperial.requests[0]?.query.get("asset")).toBe("BTC");

    vi.setSystemTime(FIXTURE_CLOCK_START + 4_999);
    await cache.lookup("BTC");
    expect(imperial.requestsTo(HALT_PATH)).toBe(1);

    vi.setSystemTime(FIXTURE_CLOCK_START + 5_000);
    await cache.lookup("BTC");
    expect(imperial.requestsTo(HALT_PATH)).toBe(2);
  });

  it("shares one Imperial call between concurrent lookups of the same market", async () => {
    const cache = createCache(imperial);

    const results = await Promise.all(Array.from({ length: 500 }, () => cache.lookup("ETH")));

    expect(imperial.requestsTo(HALT_PATH)).toBe(1);
    expect(results.every((result) => result.kind === "found")).toBe(true);
  });

  it("refuses unknown symbols without calling Imperial", async () => {
    const cache = createCache(imperial);

    expect(await cache.lookup("NOTAMARKET")).toEqual({ kind: "unknown_market" });
    expect(imperial.requests).toHaveLength(0);
  });

  it("answers unavailable before the market list has loaded", async () => {
    const cache = createCache(imperial, { listed: null });

    expect(await cache.lookup("BTC")).toMatchObject({
      kind: "unavailable",
      reason: "catalog_not_loaded",
    });
    expect(imperial.requests).toHaveLength(0);
  });

  it("maps Imperial's 400 Market not listed (delisted since the last list refresh) to unknown_market", async () => {
    imperial.haltAnswer = () => jsonResponse(400, { error: "Market not listed" });
    const cache = createCache(imperial);

    expect(await cache.lookup("TSLA")).toEqual({ kind: "unknown_market" });
  });

  it("stops at the per-minute budget and serves the last answer marked stale", async () => {
    const cache = createCache(imperial, { perMinute: 2 });
    await cache.lookup("BTC");
    await cache.lookup("ETH");
    expect(imperial.requestsTo(HALT_PATH)).toBe(2);

    vi.setSystemTime(FIXTURE_CLOCK_START + 6_000);
    const staleBtc = await cache.lookup("BTC");
    expect(staleBtc).toMatchObject({ kind: "found", halt: { stale: true } });
    expect(await cache.lookup("SOL")).toMatchObject({
      kind: "unavailable",
      reason: "budget_exhausted",
    });
    expect(imperial.requestsTo(HALT_PATH)).toBe(2);

    // Each half refills at 1 per minute.
    vi.setSystemTime(FIXTURE_CLOCK_START + 60_000);
    expect(await cache.lookup("SOL")).toMatchObject({ kind: "found", halt: { stale: false } });
    expect(cache.upstreamRequests).toBe(3);
  });

  it("keeps half the budget for markets nobody has looked up yet", async () => {
    // 4 per minute: each half holds 2 tokens and refills 2 per minute.
    const cache = createCache(imperial, { perMinute: 4 });
    await cache.lookup("BTC");

    // A visitor keeps BTC open: its 5 s refreshes drain only the warm half, then BTC is served stale.
    const refreshes = [];
    for (let round = 1; round <= 4; round += 1) {
      vi.setSystemTime(FIXTURE_CLOCK_START + round * 5_000);
      refreshes.push(await cache.lookup("BTC"));
    }
    expect(refreshes.at(-1)).toMatchObject({ kind: "found", halt: { stale: true } });

    // A first lookup of another market still reaches Imperial from the cold half.
    expect(await cache.lookup("TSLA")).toMatchObject({ kind: "found", halt: { stale: false } });
    expect(imperial.requestsTo(HALT_PATH)).toBe(4);
  });

  it("serves a stale answer when Imperial fails, and unavailable when it has none", async () => {
    const cache = createCache(imperial);
    await cache.lookup("BTC");
    imperial.haltAnswer = () => jsonResponse(503, { error: "Armada is not enabled" });

    vi.setSystemTime(FIXTURE_CLOCK_START + 10_000);
    expect(await cache.lookup("BTC")).toMatchObject({ kind: "found", halt: { stale: true } });
    expect(await cache.lookup("NVDA")).toMatchObject({
      kind: "unavailable",
      reason: "upstream_failed",
    });
  });

  it("answers rate_limited with Imperial's Retry-After on a 429 and no cached answer", async () => {
    imperial.haltAnswer = () =>
      jsonResponse(429, { error: "rate_limited", retry_after_seconds: 7 }, { "retry-after": "7" });
    const cache = createCache(imperial);

    expect(await cache.lookup("QQQ")).toEqual({
      kind: "unavailable",
      reason: "rate_limited",
      retryAfterSeconds: 7,
    });
  });

  it("reports a halt with its start time", async () => {
    imperial.haltAnswer = () =>
      jsonResponse(200, {
        market: "SPY",
        halted: true,
        haltedSinceMs: FIXTURE_CLOCK_START - 60_000,
        planned: true,
        warehoused: true,
        failover: false,
      });
    const cache = createCache(imperial);

    expect(await cache.lookup("SPY")).toMatchObject({
      kind: "found",
      halt: {
        halted: true,
        planned: true,
        warehoused: true,
        haltedSince: "2026-12-13T13:23:28.000Z",
      },
    });
  });
});
