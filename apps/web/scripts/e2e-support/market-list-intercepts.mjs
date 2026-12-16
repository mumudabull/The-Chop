// File: apps/web/scripts/e2e-support/market-list-intercepts.mjs
// Purpose: TEST SUPPORT ONLY for the browser audits (audit-app-shell.mjs, audit-market-list.mjs). Answers the
// browser's chop-api /health and market requests (GET /v1/markets, /v1/prices and /v1/markets/:symbol/halt) inside Playwright
// from recorded-market-list.json, a real chop-api body recorded against Imperial's live API, so audits run without
// chop-api, Imperial or network access. Scenario hooks let an audit hold, fail or throttle any of the three routes.
// Nothing in the app imports this file.

import { readFile } from "node:fs/promises";

const RECORDED_MARKET_LIST_URL = new URL("./recorded-market-list.json", import.meta.url);

/** The recorded GET /v1/markets body: { status, markets }. */
export async function loadRecordedMarketList() {
  const recorded = JSON.parse(await readFile(RECORDED_MARKET_LIST_URL, "utf8"));
  return recorded.body;
}

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "Retry-After",
};

/** Stamps the recorded status with the current time so the list reads as fresh. */
function freshStatus(recordedStatus) {
  const now = new Date().toISOString();
  return { ...recordedStatus, pricesUpdatedAt: now, catalogUpdatedAt: now };
}

export function buildPriceListBody(marketList, pollNumber) {
  return {
    status: freshStatus(marketList.status),
    prices: marketList.markets.map((market, index) => ({
      symbol: market.symbol,
      // Moves the first market's mark by one tick on every poll so the audit can see live merging work.
      markPrice:
        index === 0 && market.markPrice !== null
          ? Number(
              (market.markPrice + pollNumber * 10 ** -market.priceDecimals).toFixed(
                market.priceDecimals,
              ),
            )
          : market.markPrice,
      dailyPriceChangePercent: market.dailyPriceChangePercent,
      bestBid: market.bestBid,
      bestAsk: market.bestAsk,
      priceSource: market.priceSource,
      priceObservedAt: market.priceObservedAt,
    })),
  };
}

export function buildHaltBody(symbol, flags = {}) {
  return {
    halt: {
      symbol,
      halted: false,
      planned: false,
      warehoused: false,
      failover: false,
      haltedSince: null,
      observedAt: new Date().toISOString(),
      stale: false,
      ...flags,
    },
  };
}

/** A /health body in the shape apps/chop-api/src/routes/health.ts returns, live and stamped with now. */
export function buildLiveHealthBody(marketCount) {
  const now = Date.now();
  return {
    status: "ok",
    service: "chop-api",
    uptimeSeconds: 60,
    timestamp: new Date(now).toISOString(),
    marketData: {
      state: "live",
      priceSource: "stream",
      pricesUpdatedAt: new Date(now - 1000).toISOString(),
      priceAgeMilliseconds: 1000,
      catalogUpdatedAt: new Date(now - 20_000).toISOString(),
      catalogAgeMilliseconds: 20_000,
      marketCount,
      streamConnected: true,
      rateLimitedUntil: null,
    },
  };
}

export async function fulfillJson(route, status, body, extraHeaders = {}) {
  await route.fulfill({
    status,
    contentType: "application/json",
    headers: { ...CORS_HEADERS, "cache-control": "no-store", ...extraHeaders },
    body: JSON.stringify(body),
  });
}

/**
 * Routes the three market endpoints on `context` for `chopApiOrigin`. `scenario` may override any route:
 * { markets?(route), prices?(route, pollNumber), halt?(route, symbol) }; an override returns true when it handled
 * the request. `haltFlags` maps symbols to halt flags for the default halt answer.
 */
export async function interceptMarketList(context, chopApiOrigin, marketList, options = {}) {
  const { scenario = {}, haltFlags = {} } = options;
  let pollNumber = 0;
  await context.route(`${chopApiOrigin}/v1/markets`, async (route) => {
    if (scenario.markets !== undefined && (await scenario.markets(route))) {
      return;
    }
    await fulfillJson(route, 200, { ...marketList, status: freshStatus(marketList.status) });
  });
  await context.route(`${chopApiOrigin}/v1/prices`, async (route) => {
    pollNumber += 1;
    if (scenario.prices !== undefined && (await scenario.prices(route, pollNumber))) {
      return;
    }
    await fulfillJson(route, 200, buildPriceListBody(marketList, pollNumber));
  });
  await context.route(
    new RegExp(`^${chopApiOrigin.replace(/[.]/g, "\\.")}/v1/markets/[^/]+/halt$`),
    async (route) => {
      const symbol = decodeURIComponent(
        new URL(route.request().url()).pathname.split("/")[3] ?? "",
      );
      if (scenario.halt !== undefined && (await scenario.halt(route, symbol))) {
        return;
      }
      await fulfillJson(route, 200, buildHaltBody(symbol, haltFlags[symbol] ?? {}));
    },
  );
}
