// File: apps/web/src/lib/chop-api/health-response.ts
// Purpose: runtime schema for chop-api's GET /health body (apps/chop-api/src/routes/health.ts). The DataChip
// trusts nothing it has not validated: a body that does not match is treated as the service being
// unreachable rather than shown half-parsed.

import { z } from "zod";

/** chop-api's freshness states (apps/chop-api/src/market-data/data-status.ts), in wire spelling. */
export const MARKET_DATA_STATES = [
  "live",
  "fallback",
  "delayed",
  "rate_limited",
  "offline",
] as const;

export type MarketDataState = (typeof MARKET_DATA_STATES)[number];

/** Where the newest price came from: Imperial's /ws/market stream or the REST market list. */
export type PriceSource = "stream" | "rest";

const isoTimestampSchema = z.iso.datetime({ offset: true });
const nonNegativeMillisecondsSchema = z.number().nonnegative();

const marketDataStatusSchema = z.object({
  state: z.enum(MARKET_DATA_STATES),
  priceSource: z.enum(["stream", "rest"]).nullable(),
  pricesUpdatedAt: isoTimestampSchema.nullable(),
  priceAgeMilliseconds: nonNegativeMillisecondsSchema.nullable(),
  catalogUpdatedAt: isoTimestampSchema.nullable(),
  catalogAgeMilliseconds: nonNegativeMillisecondsSchema.nullable(),
  marketCount: z.number().int().nonnegative(),
  streamConnected: z.boolean(),
  rateLimitedUntil: isoTimestampSchema.nullable(),
});

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("chop-api"),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: isoTimestampSchema,
  marketData: marketDataStatusSchema,
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export type MarketDataStatus = HealthResponse["marketData"];

/** Parses an unknown JSON body; returns null when it is not a valid chop-api health response. */
export function parseHealthResponse(body: unknown): HealthResponse | null {
  const parseResult = healthResponseSchema.safeParse(body);
  return parseResult.success ? parseResult.data : null;
}
