// File: apps/chop-api/src/routes/health.ts
// Purpose: liveness endpoint (`GET /health`) for the reverse proxy, process manager and uptime monitoring, which
// also reports market-data freshness for the web app's DataChip (state, source and age of the newest price and of
// the market list). It reads only chop-api's in-memory state and never calls Imperial, and it answers 200 whenever
// the process is up: an Imperial outage shows in `marketData.state`, so it does not make the VPS health check
// restart a healthy chop-api.

import type { FastifyPluginCallback } from "fastify";
import type { MarketDataService, MarketDataStatus } from "../market-data/market-data-service.js";

export const SERVICE_NAME = "chop-api";

export interface HealthResponse {
  readonly status: "ok";
  readonly service: typeof SERVICE_NAME;
  readonly uptimeSeconds: number;
  /** Server time as an ISO 8601 UTC string. */
  readonly timestamp: string;
  readonly marketData: MarketDataStatus;
}

export interface HealthRoutesOptions {
  readonly marketData: Pick<MarketDataService, "getStatus">;
}

const nullableString = { type: ["string", "null"] } as const;
const nullableNumber = { type: ["number", "null"], minimum: 0 } as const;

const healthResponseSchema = {
  type: "object",
  required: ["status", "service", "uptimeSeconds", "timestamp", "marketData"],
  additionalProperties: false,
  properties: {
    status: { type: "string", const: "ok" },
    service: { type: "string", const: SERVICE_NAME },
    uptimeSeconds: { type: "number", minimum: 0 },
    timestamp: { type: "string", format: "date-time" },
    marketData: {
      type: "object",
      additionalProperties: false,
      required: [
        "state",
        "priceSource",
        "pricesUpdatedAt",
        "priceAgeMilliseconds",
        "catalogUpdatedAt",
        "catalogAgeMilliseconds",
        "marketCount",
        "streamConnected",
        "rateLimitedUntil",
      ],
      properties: {
        state: { type: "string", enum: ["live", "fallback", "delayed", "rate_limited", "offline"] },
        priceSource: { type: ["string", "null"], enum: ["stream", "rest", null] },
        pricesUpdatedAt: nullableString,
        priceAgeMilliseconds: nullableNumber,
        catalogUpdatedAt: nullableString,
        catalogAgeMilliseconds: nullableNumber,
        marketCount: { type: "integer", minimum: 0 },
        streamConnected: { type: "boolean" },
        rateLimitedUntil: nullableString,
      },
    },
  },
} as const;

export const healthRoutes: FastifyPluginCallback<HealthRoutesOptions> = (app, options, done) => {
  app.get<{ Reply: HealthResponse }>(
    "/health",
    { schema: { response: { 200: healthResponseSchema } } },
    (_request, reply) => {
      void reply.header("cache-control", "no-store");
      return {
        status: "ok",
        service: SERVICE_NAME,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        marketData: options.marketData.getStatus(),
      };
    },
  );
  done();
};
