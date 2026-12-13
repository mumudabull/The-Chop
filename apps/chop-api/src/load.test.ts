// File: apps/chop-api/src/load.test.ts
// Purpose: CI-sized version of T3's "done when" check: 1,000 visitors from 1,000 different IPs open the board at
// the same moment (health, market list, prices, one market's halt status), and Imperial must see a fixed number of
// requests that does not grow with the visitor count. The full timed run against live Imperial is
// `pnpm --filter @the-chop/chop-api load-test` (scripts/load-test.ts).

import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import type { HealthResponse } from "./routes/health.js";
import { buildServer } from "./server.js";
import { FIXTURE_CLOCK_START, FakeImperial } from "./test-support/fake-imperial.js";

const VISITORS = 1_000;
const CHOP_MARKETS = ["BTC", "ETH", "SOL", "SPY", "QQQ", "NVDA", "TSLA"] as const;

/** A distinct documentation-range-style address per visitor (10.x.y.z). */
function visitorAddress(index: number): string {
  return `10.${Math.floor(index / 65_536) % 256}.${Math.floor(index / 256) % 256}.${index % 256}`;
}

describe("1,000 simultaneous visitors", () => {
  let server: FastifyInstance;

  afterEach(async () => {
    await server.close();
  });

  it("are served from the cache while Imperial sees a constant number of requests", async () => {
    const imperial = new FakeImperial();
    const clockOffset = FIXTURE_CLOCK_START - Date.now();
    server = await buildServer(loadConfig({ NODE_ENV: "test", CHOP_API_LOG_LEVEL: "silent" }), {
      fetch: imperial.fetch,
      streamConnector: imperial.connector,
      now: () => Date.now() + clockOffset,
    });
    await server.ready();
    // Wait for the first market list, as a real deployment has it before visitors arrive.
    const deadline = Date.now() + 2_000;
    for (;;) {
      const health = await server.inject({ method: "GET", url: "/health" });
      if (health.json<HealthResponse>().marketData.marketCount > 0) {
        break;
      }
      if (Date.now() > deadline) {
        throw new Error("market list never loaded");
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    imperial.openStreamWithSnapshot();
    const upstreamBefore = imperial.requests.length;

    const visits = Array.from({ length: VISITORS }, async (_unused, index) => {
      const remoteAddress = visitorAddress(index);
      const market = CHOP_MARKETS[index % CHOP_MARKETS.length] ?? "BTC";
      const urls = ["/health", "/v1/markets", "/v1/prices", `/v1/markets/${market}/halt`];
      const responses = await Promise.all(
        urls.map((url) => server.inject({ method: "GET", url, remoteAddress })),
      );
      return responses.map((response) => response.statusCode);
    });
    const statuses = (await Promise.all(visits)).flat();

    expect(statuses).toHaveLength(VISITORS * 4);
    expect(statuses.every((status) => status === 200)).toBe(true);

    const upstreamDuringVisits = imperial.requests.slice(upstreamBefore);
    // Halt lookups: at most one per market (single flight, 5 s cache). The market list is on its own schedule and
    // may refresh once in this window; nothing scales with the 1,000 visitors.
    const haltCalls = upstreamDuringVisits.filter(
      (request) => request.path === "/api/v1/armada/halt",
    );
    const listCalls = upstreamDuringVisits.filter(
      (request) => request.path === "/api/v1/armada/markets",
    );
    expect(haltCalls.length).toBeLessThanOrEqual(CHOP_MARKETS.length);
    expect(listCalls.length).toBeLessThanOrEqual(1);
    expect(upstreamDuringVisits.length).toBeLessThanOrEqual(CHOP_MARKETS.length + 1);
  });
});
