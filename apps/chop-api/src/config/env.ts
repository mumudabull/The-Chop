// File: apps/chop-api/src/config/env.ts
// Purpose: validates chop-api's environment variables once at startup and exposes them as a typed,
// immutable config object. Invalid configuration stops the process before it accepts traffic, including a
// market-data and sign-in setup whose planned Imperial request rate would not fit inside Imperial's documented
// budget for one server IP.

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
  readonly auth: AuthConfig;
  readonly funds: FundsConfig;
}

/** Deposit and withdraw (T5) settings. */
export interface FundsConfig {
  /**
   * Solana JSON-RPC endpoint chop-api uses to read wallet USDC balances, submit signed deposit and withdraw
   * transactions and follow their confirmation. Server-side only, so a paid RPC key never reaches the browser.
   */
  readonly solanaRpcUrl: string;
  /** Build and submit requests one visitor IP may make per minute (POST /v1/funds/transfers and /submit). */
  readonly transferRequestsPerVisitorPerMinute: number;
}

/** Solana's public mainnet RPC. Rate limited and not meant for production traffic; set a dedicated one there. */
export const PUBLIC_SOLANA_MAINNET_RPC_URL = "https://api.mainnet-beta.solana.com";

/** Wallet sign-in (T4) limits. */
export interface AuthConfig {
  /** Sign-in attempts one visitor IP may make per minute (POST /v1/auth/sign-in). */
  readonly signInRequestsPerVisitorPerMinute: number;
  /**
   * Sign-ins chop-api may forward to Imperial per minute across all visitors. Each one costs two unsigned
   * Imperial calls (/mobile/connect and /mobile/exchange), which share the server IP's budget with market data.
   */
  readonly signInUpstreamPerMinute: number;
}

/** Unsigned Imperial calls one forwarded sign-in makes: POST /mobile/connect, then POST /mobile/exchange. */
export const IMPERIAL_CALLS_PER_SIGN_IN = 2;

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
    // T4. A person signs in once per visit; 10 per minute per IP covers retries and a few people behind one NAT.
    CHOP_API_SIGN_IN_PER_VISITOR_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(10),
    // T4. 25 sign-ins (50 Imperial calls) per minute across all visitors; see the budget check below.
    CHOP_API_SIGN_IN_UPSTREAM_PER_MINUTE: z.coerce.number().int().min(1).max(300).default(25),
    // T5. [Open] Which RPC provider production uses is the owner's choice; the public endpoint is rate limited.
    CHOP_API_SOLANA_RPC_URL: z.url({ protocol: /^https?$/ }).default(PUBLIC_SOLANA_MAINNET_RPC_URL),
    // T5. A deposit or withdrawal is one build plus one submit; 20 per minute allows retries after a declined
    // signature while stopping a script from draining a wallet's sponsored transactions.
    CHOP_API_TRANSFERS_PER_VISITOR_PER_MINUTE: z.coerce.number().int().min(2).max(600).default(20),
  })
  .superRefine((environment, context) => {
    // Worst case unsigned Imperial request rate from this server IP: the REST fallback poll (which also refreshes
    // the catalog) running continuously, the halt budget used in full, and the sign-in budget used in full. The
    // stream is outside the limit, and signed calls (balances, from T4) are keyed per wallet, not per IP.
    // [Assumption] Imperial keys unsigned /mobile/connect and /mobile/exchange calls by IP like other unsigned calls.
    const plannedRequestsPerMinute =
      60 / environment.CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS +
      environment.CHOP_API_HALT_UPSTREAM_PER_MINUTE +
      environment.CHOP_API_SIGN_IN_UPSTREAM_PER_MINUTE * IMPERIAL_CALLS_PER_SIGN_IN;
    const allowedRequestsPerMinute =
      IMPERIAL_DOCUMENTED_RATE_LIMIT.sustainedRequestsPerMinute * MARKET_DATA_BUDGET_SHARE;
    if (plannedRequestsPerMinute > allowedRequestsPerMinute) {
      context.addIssue({
        code: "custom",
        path: ["CHOP_API_HALT_UPSTREAM_PER_MINUTE"],
        message: `market data and sign-in would plan ${Math.ceil(plannedRequestsPerMinute)} Imperial requests per minute; keep it at or below ${allowedRequestsPerMinute} (fallback polls plus halt budget plus two calls per sign-in)`,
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
    // Signed deposit and withdraw transactions travel to this address.
    if (!environment.CHOP_API_SOLANA_RPC_URL.startsWith("https://")) {
      context.addIssue({
        code: "custom",
        path: ["CHOP_API_SOLANA_RPC_URL"],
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
    auth: Object.freeze({
      signInRequestsPerVisitorPerMinute: environment.CHOP_API_SIGN_IN_PER_VISITOR_PER_MINUTE,
      signInUpstreamPerMinute: environment.CHOP_API_SIGN_IN_UPSTREAM_PER_MINUTE,
    }),
    funds: Object.freeze({
      solanaRpcUrl: environment.CHOP_API_SOLANA_RPC_URL,
      transferRequestsPerVisitorPerMinute: environment.CHOP_API_TRANSFERS_PER_VISITOR_PER_MINUTE,
    }),
  });
}
