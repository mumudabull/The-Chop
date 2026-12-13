// File: apps/chop-api/src/config/env.ts
// Purpose: validates chop-api's environment variables once at startup and exposes them as a typed,
// immutable config object. Invalid configuration stops the process before it accepts traffic, including a
// market-data setup whose planned Imperial request rate would not fit inside Imperial's documented budget.

import {
  IMPERIAL_DOCUMENTED_RATE_LIMIT,
  IMPERIAL_PRODUCTION_BASE_URL,
} from "@the-chop/imperial-client";
import { z } from "zod";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
const DEVELOPMENT_DEFAULT_ORIGINS = ["http://localhost:3000"] as const;

export type DeploymentEnvironment = "development" | "test" | "production";
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface ChopApiConfig {
  readonly environment: DeploymentEnvironment;
  readonly logLevel: LogLevel;
  readonly server: {
    readonly host: string;
    readonly port: number;
    /** Trust X-Forwarded-* headers from the reverse proxy (Caddy or Nginx) so `request.ip` is the visitor's IP. */
    readonly trustProxy: boolean;
  };
  readonly cors: {
    /** Exact browser origins allowed to call chop-api. */
    readonly allowedOrigins: readonly string[];
  };
  /** Per-visitor (per-IP) request limit on chop-api itself. */
  readonly visitorRateLimit: {
    readonly requestsPerMinute: number;
  };
  readonly marketData: MarketDataConfig;
}

export interface MarketDataConfig {
  /** Imperial API origin. Production: https://api.imperial.trade. */
  readonly imperialBaseUrl: string;
  /** Use Imperial's /ws/market stream for live prices. When off, prices come from REST polling only. */
  readonly streamEnabled: boolean;
  /** How often the full market list (GET /armada/markets) is refreshed while the stream is live. */
  readonly catalogRefreshMilliseconds: number;
  /** How often GET /armada/markets is polled for prices while the stream is down (REST fallback). */
  readonly fallbackPriceRefreshMilliseconds: number;
  /** How long one market's halt status (GET /armada/halt) is reused before Imperial is asked again. */
  readonly haltCacheMilliseconds: number;
  /** Most GET /armada/halt calls chop-api may send to Imperial per minute, across all markets. */
  readonly haltUpstreamRequestsPerMinute: number;
}

/**
 * Share of Imperial's documented unsigned budget (600 requests/minute per IP) that market data may plan to use.
 * The rest stays free for other unsigned calls chop-api will make from the same server IP (quotes and previews
 * from T6 on). [Assumption] Imperial's limit as documented in the spec's "Rate limits" section on 2026-12-12.
 */
export const MARKET_DATA_BUDGET_SHARE = 0.9;

/** Thrown when the environment does not satisfy the schema; the message lists every problem found. */
export class ConfigValidationError extends Error {
  constructor(details: string) {
    super(`Invalid chop-api configuration:\n${details}`);
    this.name = "ConfigValidationError";
  }
}

/** True when the value is a bare http(s) origin such as `https://snibbu.fun`, with no path, query or trailing slash. */
function isBareOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value;
  } catch {
    return false;
  }
}

const allowedOriginsSchema = z
  .string()
  .transform((rawList) =>
    rawList
      .split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  )
  .pipe(
    z.array(
      z.string().refine(isBareOrigin, {
        error: "each origin must look like https://example.com (scheme and host only)",
      }),
    ),
  );

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    // Loopback by default: in production chop-api sits behind a reverse proxy on the same VPS.
    CHOP_API_HOST: z.string().trim().min(1).default("127.0.0.1"),
    CHOP_API_PORT: z.coerce.number().int().min(1).max(65_535).default(8787),
    CHOP_API_LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
    CHOP_API_TRUST_PROXY: z.stringbool().default(false),
    CHOP_API_ALLOWED_ORIGINS: allowedOriginsSchema.optional(),
    // Per visitor IP. A board polls prices every 2 s (30/min) plus health, list and halt reads, so 300 leaves
    // room for several tabs behind one address while still stopping a scraper.
    CHOP_API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(100_000).default(300),
    CHOP_API_IMPERIAL_BASE_URL: z
      .url({ protocol: /^https?$/ })
      .default(IMPERIAL_PRODUCTION_BASE_URL),
    CHOP_API_MARKET_STREAM_ENABLED: z.stringbool().default(true),
    // Plan section 8, T3: markets 60 s, prices 2 s, halts 5 s.
    CHOP_API_CATALOG_REFRESH_SECONDS: z.coerce.number().min(5).max(3_600).default(60),
    CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS: z.coerce.number().min(1).max(60).default(2),
    CHOP_API_HALT_CACHE_SECONDS: z.coerce.number().min(1).max(300).default(5),
    CHOP_API_HALT_UPSTREAM_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(240),
  })
  .superRefine((environment, context) => {
    // Worst case Imperial request rate planned by market data: the REST fallback poll (which also refreshes the
    // catalog) running continuously, plus the halt budget used in full. The stream itself is outside the limit.
    const plannedRequestsPerMinute =
      60 / environment.CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS +
      environment.CHOP_API_HALT_UPSTREAM_PER_MINUTE;
    const allowedRequestsPerMinute =
      IMPERIAL_DOCUMENTED_RATE_LIMIT.sustainedRequestsPerMinute * MARKET_DATA_BUDGET_SHARE;
    if (plannedRequestsPerMinute > allowedRequestsPerMinute) {
      context.addIssue({
        code: "custom",
        path: ["CHOP_API_HALT_UPSTREAM_PER_MINUTE"],
        message: `market data would plan ${Math.ceil(plannedRequestsPerMinute)} Imperial requests per minute; keep it at or below ${allowedRequestsPerMinute} (fallback polls plus halt budget)`,
      });
    }
    if (
      environment.CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS >
      environment.CHOP_API_CATALOG_REFRESH_SECONDS
    ) {
      context.addIssue({
        code: "custom",
        path: ["CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS"],
        message: "must not be longer than CHOP_API_CATALOG_REFRESH_SECONDS",
      });
    }

    if (environment.NODE_ENV !== "production") {
      return;
    }
    if (!environment.CHOP_API_IMPERIAL_BASE_URL.startsWith("https://")) {
      context.addIssue({
        code: "custom",
        path: ["CHOP_API_IMPERIAL_BASE_URL"],
        message: "must use https in production",
      });
    }
    // Production must name its origins explicitly; falling back to localhost there would silently
    // break the deployed front end, and a wildcard would let any site drive users' trading calls.
    const origins = environment.CHOP_API_ALLOWED_ORIGINS ?? [];
    if (origins.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["CHOP_API_ALLOWED_ORIGINS"],
        message: "is required in production",
      });
    }
    for (const origin of origins) {
      if (!origin.startsWith("https://")) {
        context.addIssue({
          code: "custom",
          path: ["CHOP_API_ALLOWED_ORIGINS"],
          message: `origin ${origin} must use https in production`,
        });
      }
    }
  });

/**
 * Parses and validates a raw environment (normally `process.env`).
 * Empty strings are treated as unset, so a variable copied from `.env.example` with no value
 * falls back to its default instead of failing validation.
 */
export function loadConfig(
  rawEnvironment: Readonly<Record<string, string | undefined>>,
): ChopApiConfig {
  const definedEntries = Object.entries(rawEnvironment).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && entry[1].trim() !== "",
  );
  const result = environmentSchema.safeParse(Object.fromEntries(definedEntries));
  if (!result.success) {
    throw new ConfigValidationError(z.prettifyError(result.error));
  }

  const environment = result.data;
  return Object.freeze({
    environment: environment.NODE_ENV,
    logLevel: environment.CHOP_API_LOG_LEVEL,
    server: Object.freeze({
      host: environment.CHOP_API_HOST,
      port: environment.CHOP_API_PORT,
      trustProxy: environment.CHOP_API_TRUST_PROXY,
    }),
    cors: Object.freeze({
      allowedOrigins: Object.freeze(
        environment.CHOP_API_ALLOWED_ORIGINS ?? [...DEVELOPMENT_DEFAULT_ORIGINS],
      ),
    }),
    visitorRateLimit: Object.freeze({
      requestsPerMinute: environment.CHOP_API_RATE_LIMIT_PER_MINUTE,
    }),
    marketData: Object.freeze({
      // Normalized to a bare origin; ImperialClient rejects anything with a path.
      imperialBaseUrl: new URL(environment.CHOP_API_IMPERIAL_BASE_URL).origin,
      streamEnabled: environment.CHOP_API_MARKET_STREAM_ENABLED,
      catalogRefreshMilliseconds: environment.CHOP_API_CATALOG_REFRESH_SECONDS * 1000,
      fallbackPriceRefreshMilliseconds: environment.CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS * 1000,
      haltCacheMilliseconds: environment.CHOP_API_HALT_CACHE_SECONDS * 1000,
      haltUpstreamRequestsPerMinute: environment.CHOP_API_HALT_UPSTREAM_PER_MINUTE,
    }),
  });
}
