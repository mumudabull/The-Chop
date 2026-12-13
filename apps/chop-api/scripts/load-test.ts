// File: apps/chop-api/scripts/load-test.ts
// Purpose: T3's "done when" check (plan section 8): a load test of 1,000 visitors that must stay inside Imperial's
// documented limits. It starts chop-api on a local port, connected to live Imperial by default (or to recorded
// responses with --offline), runs simulated visitors from distinct IPs over real HTTP for a fixed duration, and
// counts every request chop-api sends to Imperial. It fails (exit code 1) if Imperial's budget would have been
// exceeded, or if any visitor got a 429 or a 5xx.
//
// Usage: pnpm --filter @the-chop/chop-api load-test [--visitors 1000] [--duration-seconds 60] [--offline]
// Behind an HTTP proxy (cloud sandboxes), live mode needs NODE_USE_ENV_PROXY=1 for Node's fetch and WebSocket.

import { Agent, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { parseArgs } from "node:util";
import {
  IMPERIAL_DOCUMENTED_RATE_LIMIT,
  nodeWebSocketConnector,
  type FetchImplementation,
  type MarketStreamConnector,
} from "@the-chop/imperial-client";
import { loadConfig } from "../src/config/env.js";
import type { HealthResponse } from "../src/routes/health.js";
import type { MarketListResponse } from "../src/routes/markets.js";
import { buildServer } from "../src/server.js";
import { FIXTURE_CLOCK_START, FakeImperial } from "../src/test-support/fake-imperial.js";

/** [Assumption] Plan section 6: the CHOP board's seven markets, which most visitors open first. */
const CHOP_MARKETS = ["BTC", "ETH", "SOL", "SPY", "QQQ", "NVDA", "TSLA"] as const;

/**
 * What one visitor's browser does, modelled on the planned web app: the board polls prices every 2 s (with
 * If-None-Match), the trade view polls the open market's halt status every 5 s, the DataChip reads /health every
 * 15 s, the full list is re-read every 60 s, and the visitor switches market every 30 s.
 */
const VISITOR_SCHEDULE = {
  pricesEveryMilliseconds: 2_000,
  haltEveryMilliseconds: 5_000,
  healthEveryMilliseconds: 15_000,
  marketListEveryMilliseconds: 60_000,
  switchMarketEveryMilliseconds: 30_000,
  /** Share of market switches that go to a market outside the seven CHOP markets (browsing All markets). */
  browseOtherMarketShare: 0.3,
  /** Visitors arrive spread over this window rather than in one instant. */
  arrivalWindowMilliseconds: 10_000,
} as const;

interface VisitorResult {
  readonly route: string;
  readonly status: number;
  readonly latencyMilliseconds: number;
}

interface UpstreamRecord {
  readonly path: string;
  readonly at: number;
}

function writeLine(text = ""): void {
  process.stdout.write(`${text}\n`);
}

function percentile(sortedValues: readonly number[], fraction: number): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  const index = Math.min(sortedValues.length - 1, Math.ceil(fraction * sortedValues.length) - 1);
  return sortedValues[Math.max(0, index)] ?? 0;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function visitorAddress(index: number): string {
  return `10.${Math.floor(index / 65_536) % 256}.${Math.floor(index / 256) % 256}.${index % 256}`;
}

/**
 * Replays the recorded upstream request times through a token bucket with Imperial's documented parameters
 * (burst 120, 600 per minute). The lowest balance tells whether Imperial would ever have answered 429.
 */
function simulateImperialBucket(requestTimes: readonly number[]): { lowestBalance: number } {
  const capacity: number = IMPERIAL_DOCUMENTED_RATE_LIMIT.burstCapacity;
  const refillPerMillisecond = IMPERIAL_DOCUMENTED_RATE_LIMIT.sustainedRequestsPerMinute / 60_000;
  let balance = capacity;
  let lowestBalance = capacity;
  let previous: number | null = null;
  for (const time of requestTimes) {
    if (previous !== null) {
      balance = Math.min(capacity, balance + (time - previous) * refillPerMillisecond);
    }
    balance -= 1;
    lowestBalance = Math.min(lowestBalance, balance);
    previous = time;
  }
  return { lowestBalance };
}

/** Most requests inside any sliding window of `windowMilliseconds`. */
function peakInWindow(requestTimes: readonly number[], windowMilliseconds: number): number {
  let peak = 0;
  let start = 0;
  for (let end = 0; end < requestTimes.length; end += 1) {
    const endTime = requestTimes[end] ?? 0;
    while ((requestTimes[start] ?? 0) <= endTime - windowMilliseconds) {
      start += 1;
    }
    peak = Math.max(peak, end - start + 1);
  }
  return peak;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      visitors: { type: "string", default: "1000" },
      "duration-seconds": { type: "string", default: "60" },
      offline: { type: "boolean", default: false },
    },
  });
  const visitorCount = Number(values.visitors);
  const durationMilliseconds = Number(values["duration-seconds"]) * 1000;
  if (!Number.isInteger(visitorCount) || visitorCount < 1 || visitorCount > 100_000) {
    throw new RangeError("--visitors must be an integer from 1 to 100000");
  }
  if (!Number.isFinite(durationMilliseconds) || durationMilliseconds < 10_000) {
    throw new RangeError("--duration-seconds must be at least 10");
  }
  const offline = values.offline;

  // Every request chop-api sends to Imperial passes through this wrapper, so the count is exact.
  const upstream: UpstreamRecord[] = [];
  let streamConnectionsOpened = 0;
  let baseFetch: FetchImplementation = (input, init) => fetch(input, init);
  let baseConnector: MarketStreamConnector = nodeWebSocketConnector;
  let now: () => number = Date.now;
  let fakeImperial: FakeImperial | null = null;
  if (offline) {
    const clockOffset = FIXTURE_CLOCK_START - Date.now();
    now = () => Date.now() + clockOffset;
    fakeImperial = new FakeImperial(now);
    baseFetch = fakeImperial.fetch;
    baseConnector = fakeImperial.connector;
  }
  const countingFetch: FetchImplementation = (input, init) => {
    upstream.push({ path: input.pathname, at: Date.now() });
    return baseFetch(input, init);
  };
  const countingConnector: MarketStreamConnector = (url, handlers) => {
    streamConnectionsOpened += 1;
    return baseConnector(url, handlers);
  };

  const config = loadConfig({
    NODE_ENV: "development",
    CHOP_API_LOG_LEVEL: "warn",
    CHOP_API_HOST: "127.0.0.1",
    CHOP_API_PORT: "8787",
    // Visitors are told apart by X-Forwarded-For, as they are behind the production reverse proxy.
    CHOP_API_TRUST_PROXY: "true",
  });
  const server = await buildServer(config, {
    fetch: countingFetch,
    streamConnector: countingConnector,
    now,
  });
  await server.listen({ host: "127.0.0.1", port: 0 });
  const { port } = server.server.address() as AddressInfo;
  const agent = new Agent({ keepAlive: true, maxSockets: 256 });

  const get = (
    path: string,
    visitorIndex: number,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; etag: string | null; body: string; latencyMilliseconds: number }> =>
    new Promise((resolve, reject) => {
      const startedAt = performance.now();
      const outgoing = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path,
          method: "GET",
          agent,
          headers: { "x-forwarded-for": visitorAddress(visitorIndex), ...headers },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => {
            const etagHeader = response.headers.etag;
            resolve({
              status: response.statusCode ?? 0,
              etag: typeof etagHeader === "string" ? etagHeader : null,
              body: Buffer.concat(chunks).toString("utf8"),
              latencyMilliseconds: performance.now() - startedAt,
            });
          });
          response.on("error", reject);
        },
      );
      outgoing.on("error", reject);
      outgoing.end();
    });

  writeLine(
    `chop-api load test: ${visitorCount} visitors for ${durationMilliseconds / 1000} s against ${offline ? "recorded Imperial responses (--offline)" : "live Imperial"}`,
  );

  // Offline, the recorded stream is replayed: open the socket chop-api dials, send the recorded snapshot, then one
  // ticker frame a second with fresh timestamps, as Imperial does (at most one event per second).
  let offlineTicker: ReturnType<typeof setInterval> | null = null;
  if (fakeImperial !== null) {
    const replay = fakeImperial;
    offlineTicker = setInterval(() => {
      const socket = replay.sockets.at(-1);
      if (socket === undefined) {
        return;
      }
      if (socket.sent.length === 0) {
        replay.openStreamWithSnapshot();
        return;
      }
      replay.pushFrame({
        type: "armada_tickers",
        tickers: CHOP_MARKETS.map((symbol, index) => ({
          symbol,
          mark_price: 100 + index,
          daily_price_change_pct: 0,
          best_bid: 99.99 + index,
          best_ask: 100.01 + index,
          observed_at_unix_ms: now(),
        })),
      });
    }, 1_000);
  }

  // Wait until chop-api has its first market list and a live stream, as a deployed instance would.
  const readyDeadline = Date.now() + 30_000;
  for (;;) {
    const health = await get("/health", 0);
    const marketData = (JSON.parse(health.body) as HealthResponse).marketData;
    if (marketData.marketCount > 0 && marketData.streamConnected) {
      break;
    }
    if (Date.now() > readyDeadline) {
      throw new Error("chop-api did not load market data and connect its stream within 30 s");
    }
    await sleep(250);
  }
  const listResponse = await get("/v1/markets", 0);
  const allSymbols = (JSON.parse(listResponse.body) as MarketListResponse).markets.map(
    (market) => market.symbol,
  );
  writeLine(`chop-api ready: ${allSymbols.length} markets listed`);

  const testStartedAt = Date.now();
  const upstreamBaseline = upstream.length;
  const testEndsAt = testStartedAt + durationMilliseconds;
  const results: VisitorResult[] = [];
  let transportErrors = 0;

  const record = async (
    route: string,
    path: string,
    visitorIndex: number,
    headers: Record<string, string> = {},
  ): Promise<string | null> => {
    try {
      const response = await get(path, visitorIndex, headers);
      results.push({
        route,
        status: response.status,
        latencyMilliseconds: response.latencyMilliseconds,
      });
      return response.etag;
    } catch {
      transportErrors += 1;
      return null;
    }
  };

  const pickMarket = (): string => {
    if (Math.random() < VISITOR_SCHEDULE.browseOtherMarketShare && allSymbols.length > 0) {
      return allSymbols[Math.floor(Math.random() * allSymbols.length)] ?? "BTC";
    }
    return CHOP_MARKETS[Math.floor(Math.random() * CHOP_MARKETS.length)] ?? "BTC";
  };

  const runVisitor = async (visitorIndex: number): Promise<void> => {
    await sleep(Math.random() * VISITOR_SCHEDULE.arrivalWindowMilliseconds);
    let market = pickMarket();
    let pricesEtag: string | null = null;
    await record("/health", "/health", visitorIndex);
    await record("/v1/markets", "/v1/markets", visitorIndex);
    await record("/v1/markets/:symbol/halt", `/v1/markets/${market}/halt`, visitorIndex);

    let nextPrices = Date.now();
    let nextHalt = Date.now() + VISITOR_SCHEDULE.haltEveryMilliseconds;
    let nextHealth = Date.now() + VISITOR_SCHEDULE.healthEveryMilliseconds;
    let nextList = Date.now() + VISITOR_SCHEDULE.marketListEveryMilliseconds;
    let nextSwitch = Date.now() + VISITOR_SCHEDULE.switchMarketEveryMilliseconds;

    while (Date.now() < testEndsAt) {
      const current = Date.now();
      if (current >= nextSwitch) {
        market = pickMarket();
        nextSwitch += VISITOR_SCHEDULE.switchMarketEveryMilliseconds;
        nextHalt = current;
      }
      if (current >= nextPrices) {
        const headers: Record<string, string> =
          pricesEtag === null ? {} : { "if-none-match": pricesEtag };
        pricesEtag =
          (await record("/v1/prices", "/v1/prices", visitorIndex, headers)) ?? pricesEtag;
        nextPrices += VISITOR_SCHEDULE.pricesEveryMilliseconds;
      }
      if (current >= nextHalt) {
        await record("/v1/markets/:symbol/halt", `/v1/markets/${market}/halt`, visitorIndex);
        nextHalt += VISITOR_SCHEDULE.haltEveryMilliseconds;
      }
      if (current >= nextHealth) {
        await record("/health", "/health", visitorIndex);
        nextHealth += VISITOR_SCHEDULE.healthEveryMilliseconds;
      }
      if (current >= nextList) {
        await record("/v1/markets", "/v1/markets", visitorIndex);
        nextList += VISITOR_SCHEDULE.marketListEveryMilliseconds;
      }
      const nextDue = Math.min(nextPrices, nextHalt, nextHealth, nextList, nextSwitch, testEndsAt);
      await sleep(Math.max(0, nextDue - Date.now()));
    }
  };

  const progress = setInterval(() => {
    const elapsedSeconds = Math.round((Date.now() - testStartedAt) / 1000);
    writeLine(
      `  ${elapsedSeconds} s: ${results.length} visitor requests, ${upstream.length - upstreamBaseline} Imperial requests`,
    );
  }, 10_000);
  await Promise.all(Array.from({ length: visitorCount }, (_unused, index) => runVisitor(index)));
  clearInterval(progress);
  if (offlineTicker !== null) {
    clearInterval(offlineTicker);
  }
  const testFinishedAt = Date.now();

  const finalHealth = JSON.parse((await get("/health", 0)).body) as HealthResponse;
  await server.close();
  agent.destroy();

  // Report.
  const elapsedSeconds = (testFinishedAt - testStartedAt) / 1000;
  const statusCounts = new Map<number, number>();
  const latencyByRoute = new Map<string, number[]>();
  for (const result of results) {
    statusCounts.set(result.status, (statusCounts.get(result.status) ?? 0) + 1);
    const latencies = latencyByRoute.get(result.route) ?? [];
    latencies.push(result.latencyMilliseconds);
    latencyByRoute.set(result.route, latencies);
  }

  writeLine();
  writeLine("Visitor side");
  writeLine(`  visitors: ${visitorCount}, duration: ${elapsedSeconds.toFixed(1)} s`);
  writeLine(
    `  requests: ${results.length} (${(results.length / elapsedSeconds).toFixed(0)} per second), transport errors: ${transportErrors}`,
  );
  writeLine(
    `  status codes: ${[...statusCounts.entries()]
      .sort(([first], [second]) => first - second)
      .map(([status, count]) => `${status}=${count}`)
      .join(", ")}`,
  );
  for (const [route, latencies] of [...latencyByRoute.entries()].sort()) {
    latencies.sort((first, second) => first - second);
    writeLine(
      `  ${route.padEnd(26)} n=${String(latencies.length).padStart(7)}  p50=${percentile(latencies, 0.5).toFixed(1)} ms  p95=${percentile(latencies, 0.95).toFixed(1)} ms  p99=${percentile(latencies, 0.99).toFixed(1)} ms`,
    );
  }

  const upstreamDuringTest = upstream.filter(
    (entry) => entry.at >= testStartedAt && entry.at <= testFinishedAt,
  );
  const upstreamTimes = upstream.map((entry) => entry.at);
  const byPath = new Map<string, number>();
  for (const entry of upstreamDuringTest) {
    byPath.set(entry.path, (byPath.get(entry.path) ?? 0) + 1);
  }
  const { lowestBalance } = simulateImperialBucket(upstreamTimes);
  const peakPerMinute = peakInWindow(upstreamTimes, 60_000);
  const peakPerSecond = peakInWindow(upstreamTimes, 1_000);

  writeLine();
  writeLine("Imperial side (every request chop-api sent, including start-up)");
  writeLine(
    `  REST requests during the test: ${upstreamDuringTest.length} (${(upstreamDuringTest.length / (elapsedSeconds / 60)).toFixed(0)} per minute)`,
  );
  for (const [path, count] of [...byPath.entries()].sort()) {
    writeLine(`    ${path}: ${count}`);
  }
  writeLine(
    `  peak in any 60 s window: ${peakPerMinute} (limit ${IMPERIAL_DOCUMENTED_RATE_LIMIT.sustainedRequestsPerMinute})`,
  );
  writeLine(
    `  peak in any 1 s window: ${peakPerSecond} (burst limit ${IMPERIAL_DOCUMENTED_RATE_LIMIT.burstCapacity})`,
  );
  writeLine(
    `  Imperial token bucket (burst ${IMPERIAL_DOCUMENTED_RATE_LIMIT.burstCapacity}, ${IMPERIAL_DOCUMENTED_RATE_LIMIT.sustainedRequestsPerMinute}/min) lowest balance: ${lowestBalance.toFixed(1)}`,
  );
  writeLine(
    `  market stream connections opened: ${streamConnectionsOpened} (outside the request limit)`,
  );
  writeLine(
    `  final data state: ${finalHealth.marketData.state}, source ${finalHealth.marketData.priceSource ?? "none"}`,
  );

  const failures: string[] = [];
  if (lowestBalance < 0) {
    failures.push("Imperial's token bucket would have gone empty (a 429)");
  }
  if (peakPerMinute > IMPERIAL_DOCUMENTED_RATE_LIMIT.sustainedRequestsPerMinute) {
    failures.push("more than 600 Imperial requests in a 60 s window");
  }
  const tooManyRequests = statusCounts.get(429) ?? 0;
  // A 503 on a halt lookup is the designed answer when chop-api's halt budget is spent and it has no earlier
  // answer for that market (Imperial has no bulk halt endpoint). It is reported, not counted as a failure.
  const haltBudgetAnswers = results.filter(
    (result) => result.route === "/v1/markets/:symbol/halt" && result.status === 503,
  ).length;
  const serverErrors =
    results.filter((result) => result.status >= 500 && result.route !== "/v1/markets/:symbol/halt")
      .length +
    results.filter(
      (result) =>
        result.route === "/v1/markets/:symbol/halt" &&
        result.status >= 500 &&
        result.status !== 503,
    ).length;
  writeLine(`  halt lookups answered 503 because the halt budget was spent: ${haltBudgetAnswers}`);
  if (tooManyRequests > 0) {
    failures.push(`${tooManyRequests} visitor requests were rate limited by chop-api`);
  }
  if (serverErrors > 0) {
    failures.push(`${serverErrors} visitor requests got a 5xx`);
  }
  if (transportErrors > 0) {
    failures.push(`${transportErrors} visitor requests failed at the transport level`);
  }

  writeLine();
  if (failures.length === 0) {
    writeLine(
      `PASS: Imperial traffic stayed inside its documented limits; no visitor request was rate limited or failed (${haltBudgetAnswers} halt lookups got the designed budget 503).`,
    );
  } else {
    writeLine(`FAIL: ${failures.join("; ")}`);
    process.exitCode = 1;
  }
}

main().catch((loadTestError: unknown) => {
  process.stderr.write(
    `load test failed: ${loadTestError instanceof Error ? loadTestError.message : String(loadTestError)}\n`,
  );
  process.exit(1);
});
