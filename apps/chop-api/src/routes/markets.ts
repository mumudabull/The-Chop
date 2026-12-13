// File: apps/chop-api/src/routes/markets.ts
// Purpose: the public market-data routes the web app reads: the full market list, a compact price list for
// frequent polling, one market, and one market's halt status. Every answer comes from chop-api's in-memory cache;
// no route calls Imperial directly except a halt lookup on a cache miss, which the halt cache budgets.

import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from "fastify";
import type { ErrorResponse } from "../server.js";
import type { HaltCache, HaltView } from "../market-data/halt-cache.js";
import type {
  MarketDataService,
  MarketDataStatus,
  MarketView,
} from "../market-data/market-data-service.js";

export interface MarketRoutesOptions {
  readonly marketData: MarketDataService;
  readonly halts: HaltCache;
}

/** GET /v1/markets: every listed market. */
export interface MarketListResponse {
  readonly status: MarketDataStatusSummary;
  readonly markets: readonly MarketView[];
}

/** GET /v1/prices: the price fields only, for 2 s polling. */
export interface PriceListResponse {
  readonly status: MarketDataStatusSummary;
  readonly prices: readonly PriceView[];
}

export type PriceView = Pick<
  MarketView,
  | "symbol"
  | "markPrice"
  | "dailyPriceChangePercent"
  | "bestBid"
  | "bestAsk"
  | "priceSource"
  | "priceObservedAt"
>;

/** GET /v1/markets/:symbol */
export interface MarketResponse {
  readonly status: MarketDataStatusSummary;
  readonly market: MarketView;
}

/** GET /v1/markets/:symbol/halt */
export interface HaltResponse {
  readonly halt: HaltView;
}

/**
 * The status fields that only change when the data does, so list bodies stay cacheable. Ages are left to the
 * client (it has the timestamps) and to /health, which is never cached.
 */
export type MarketDataStatusSummary = Pick<
  MarketDataStatus,
  "state" | "priceSource" | "pricesUpdatedAt" | "catalogUpdatedAt"
>;

/** Imperial symbols are uppercase letters and digits, at most 11 characters today (for example 1000BONK). */
const SYMBOL_PATTERN = /^[A-Za-z0-9]{1,32}$/;
/** Most symbols one /v1/prices request may name. */
const MAX_PRICE_SYMBOLS = 50;

function summarize(status: MarketDataStatus): MarketDataStatusSummary {
  return {
    state: status.state,
    priceSource: status.priceSource,
    pricesUpdatedAt: status.pricesUpdatedAt,
    catalogUpdatedAt: status.catalogUpdatedAt,
  };
}

function toPriceView(market: MarketView): PriceView {
  return {
    symbol: market.symbol,
    markPrice: market.markPrice,
    dailyPriceChangePercent: market.dailyPriceChangePercent,
    bestBid: market.bestBid,
    bestAsk: market.bestAsk,
    priceSource: market.priceSource,
    priceObservedAt: market.priceObservedAt,
  };
}

function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  retryAfterSeconds?: number,
): FastifyReply {
  if (retryAfterSeconds !== undefined) {
    void reply.header("retry-after", String(retryAfterSeconds));
  }
  const body: ErrorResponse = { error: { code, message } };
  return reply.code(statusCode).header("cache-control", "no-store").send(body);
}

/**
 * Serves a body that is identical for every visitor until the data version or state changes. The JSON text is
 * built once per change and shared, and an ETag lets polling clients get a bodiless 304 while nothing changed.
 * This is what keeps 1,000 visitors polling every 2 s cheap.
 */
class SharedJsonBody {
  private key: string | null = null;
  private text = "";
  private etag = "";

  constructor(private readonly name: string) {}

  send(
    request: FastifyRequest,
    reply: FastifyReply,
    key: string,
    build: () => unknown,
  ): FastifyReply | string {
    if (this.key !== key) {
      this.text = JSON.stringify(build());
      this.key = key;
      this.etag = `W/"${this.name}-${key}"`;
    }
    void reply
      .header("cache-control", "no-cache")
      .header("etag", this.etag)
      .type("application/json; charset=utf-8");
    if (request.headers["if-none-match"] === this.etag) {
      return reply.code(304).send();
    }
    return this.text;
  }
}

/** Normalizes a symbol path parameter to Imperial's uppercase spelling, or null when it cannot be a symbol. */
export function normalizeSymbol(raw: string): string | null {
  return SYMBOL_PATTERN.test(raw) ? raw.toUpperCase() : null;
}

export const marketRoutes: FastifyPluginCallback<MarketRoutesOptions> = (app, options, done) => {
  const { marketData, halts } = options;
  const marketListBody = new SharedJsonBody("markets");
  const priceListBody = new SharedJsonBody("prices");

  const versionKey = (status: MarketDataStatus): string => `${marketData.version}.${status.state}`;

  app.get("/v1/markets", (request, reply) => {
    const status = marketData.getStatus();
    return marketListBody.send(request, reply, versionKey(status), (): MarketListResponse => ({
      status: summarize(status),
      markets: marketData.getMarketViews(),
    }));
  });

  app.get<{ Querystring: { symbols?: string } }>(
    "/v1/prices",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { symbols: { type: "string", maxLength: 1_000 } },
        },
      },
    },
    (request, reply) => {
      const status = marketData.getStatus();
      const rawSymbols = request.query.symbols;

      if (rawSymbols === undefined || rawSymbols.trim() === "") {
        return priceListBody.send(request, reply, versionKey(status), (): PriceListResponse => ({
          status: summarize(status),
          prices: marketData.getMarketViews().map(toPriceView),
        }));
      }

      const requested = rawSymbols
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (requested.length > MAX_PRICE_SYMBOLS) {
        return sendError(
          reply,
          400,
          "TOO_MANY_SYMBOLS",
          `At most ${MAX_PRICE_SYMBOLS} symbols per request; omit symbols for every market`,
        );
      }
      const normalized: string[] = [];
      for (const part of requested) {
        const symbol = normalizeSymbol(part);
        if (symbol === null) {
          return sendError(
            reply,
            400,
            "INVALID_SYMBOL",
            `"${part.slice(0, 40)}" is not a market symbol`,
          );
        }
        normalized.push(symbol);
      }

      // Unknown symbols are left out rather than failing the request: a market can be delisted at any time.
      const prices: PriceView[] = [];
      for (const symbol of new Set(normalized)) {
        const market = marketData.getMarketView(symbol);
        if (market !== null) {
          prices.push(toPriceView(market));
        }
      }
      void reply.header("cache-control", "no-cache");
      const body: PriceListResponse = { status: summarize(status), prices };
      return body;
    },
  );

  app.get<{ Params: { symbol: string } }>("/v1/markets/:symbol", (request, reply) => {
    const symbol = normalizeSymbol(request.params.symbol);
    if (symbol === null) {
      return sendError(reply, 400, "INVALID_SYMBOL", "Not a market symbol");
    }
    const status = marketData.getStatus();
    if (marketData.isListed(symbol) === null) {
      return sendError(reply, 503, "MARKET_DATA_UNAVAILABLE", "Market data is loading", 2);
    }
    const market = marketData.getMarketView(symbol);
    if (market === null) {
      return sendError(reply, 404, "MARKET_NOT_FOUND", `${symbol} is not listed on Imperial`);
    }
    void reply.header("cache-control", "no-cache");
    const body: MarketResponse = { status: summarize(status), market };
    return body;
  });

  app.get<{ Params: { symbol: string } }>("/v1/markets/:symbol/halt", async (request, reply) => {
    const symbol = normalizeSymbol(request.params.symbol);
    if (symbol === null) {
      return sendError(reply, 400, "INVALID_SYMBOL", "Not a market symbol");
    }
    const result = await halts.lookup(symbol);
    switch (result.kind) {
      case "found": {
        void reply.header("cache-control", "no-cache");
        const body: HaltResponse = { halt: result.halt };
        return body;
      }
      case "unknown_market":
        return sendError(reply, 404, "MARKET_NOT_FOUND", `${symbol} is not listed on Imperial`);
      case "unavailable": {
        const message =
          result.reason === "catalog_not_loaded"
            ? "Market data is loading"
            : "Halt status is temporarily unavailable";
        const code =
          result.reason === "rate_limited" || result.reason === "budget_exhausted"
            ? "UPSTREAM_RATE_LIMITED"
            : "MARKET_DATA_UNAVAILABLE";
        return sendError(reply, 503, code, message, result.retryAfterSeconds);
      }
    }
  });

  done();
};
