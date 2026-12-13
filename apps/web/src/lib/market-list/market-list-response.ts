// File: apps/web/src/lib/market-list/market-list-response.ts
// Purpose: runtime schemas for the three chop-api market reads the All markets list uses: GET /v1/markets (every
// listed market), GET /v1/prices (price fields only, polled every 2 s) and GET /v1/markets/:symbol/halt (one
// market's halt status). Shapes mirror apps/chop-api/src/routes/markets.ts and market-data-service.ts. A body that
// does not match is treated as a failed request, never shown half-parsed.

import { z } from "zod";
import { MARKET_DATA_STATES } from "@/lib/chop-api/health-response";

/** Asset categories chop-api's market directory assigns (apps/chop-api/src/market-data/market-directory.ts). */
export const MARKET_CATEGORIES = [
  "crypto",
  "equities",
  "commodities",
  "fx",
  "rates",
  "pre_ipo",
] as const;

export type MarketCategory = (typeof MARKET_CATEGORIES)[number];

const isoTimestampSchema = z.iso.datetime({ offset: true });
/** Prices and rates are finite numbers or null; a non-finite value would break formatting, so it is rejected. */
const finiteNumberSchema = z.number().refine(Number.isFinite, { error: "must be finite" });
const nullableFiniteNumberSchema = finiteNumberSchema.nullable();
const priceSourceSchema = z.enum(["stream", "rest"]);

/** chop-api's MarketDataStatusSummary: the freshness fields every market response carries. */
export const marketDataStatusSummarySchema = z.object({
  state: z.enum(MARKET_DATA_STATES),
  priceSource: priceSourceSchema.nullable(),
  pricesUpdatedAt: isoTimestampSchema.nullable(),
  catalogUpdatedAt: isoTimestampSchema.nullable(),
});

export type MarketDataStatusSummary = z.infer<typeof marketDataStatusSummarySchema>;

/** The price fields of one market, as both /v1/markets and /v1/prices send them. */
const priceFieldsSchema = z.object({
  symbol: z.string().min(1),
  markPrice: nullableFiniteNumberSchema,
  dailyPriceChangePercent: nullableFiniteNumberSchema,
  bestBid: nullableFiniteNumberSchema,
  bestAsk: nullableFiniteNumberSchema,
  priceSource: priceSourceSchema.nullable(),
  priceObservedAt: isoTimestampSchema.nullable(),
});

export type MarketPrice = z.infer<typeof priceFieldsSchema>;

/**
 * One market from GET /v1/markets. Fields the list does not use (open interest, size limits) are still validated
 * so a contract change is caught here, not in a later screen.
 */
export const marketSchema = priceFieldsSchema.extend({
  marketId: z.number().int().nonnegative(),
  // Unknown future categories are read as null ("Other") rather than failing the whole list.
  category: z.enum(MARKET_CATEGORIES).nullable().catch(null),
  displayName: z.string().min(1).nullable(),
  fundingRateHourlyPercent: nullableFiniteNumberSchema,
  referenceFundingRateHourlyPercent: nullableFiniteNumberSchema,
  volume24hUsd: nullableFiniteNumberSchema,
  openInterest: nullableFiniteNumberSchema,
  maxLeverage: finiteNumberSchema.nonnegative(),
  crossMaxLeverage: finiteNumberSchema.nonnegative(),
  reduceOnly: z.boolean(),
  priceDecimals: z.number().int().min(0).max(20),
  sizeDecimals: z.number().int().min(0).max(20),
  minOrderUsd: finiteNumberSchema.nonnegative(),
  minBaseAmount: finiteNumberSchema.nonnegative(),
  listedAt: isoTimestampSchema.nullable(),
});

export type Market = z.infer<typeof marketSchema>;

export const marketListResponseSchema = z.object({
  status: marketDataStatusSummarySchema,
  markets: z.array(marketSchema),
});

export type MarketListResponse = z.infer<typeof marketListResponseSchema>;

export const priceListResponseSchema = z.object({
  status: marketDataStatusSummarySchema,
  prices: z.array(priceFieldsSchema),
});

export type PriceListResponse = z.infer<typeof priceListResponseSchema>;

/** chop-api's HaltView: Imperial's halt flags plus when chop-api fetched them. */
export const haltStatusSchema = z.object({
  symbol: z.string().min(1),
  halted: z.boolean(),
  planned: z.boolean(),
  warehoused: z.boolean(),
  failover: z.boolean(),
  haltedSince: isoTimestampSchema.nullable(),
  observedAt: isoTimestampSchema,
  stale: z.boolean(),
});

export type HaltStatus = z.infer<typeof haltStatusSchema>;

export const haltResponseSchema = z.object({ halt: haltStatusSchema });

/** chop-api's error body: { error: { code, message } }. */
export const chopApiErrorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
