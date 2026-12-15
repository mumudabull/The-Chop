// File: apps/chop-api/src/server.ts
// Purpose: builds the chop-api Fastify instance (logging, CORS, per-IP rate limiting, error handling, the
// market-data cache, wallet sign-in, account, deposit and withdraw, and order ticket routes) from a validated config. Kept separate from the process entry point so tests can
// drive it with `inject()`, a scripted fetch and a scripted market stream, without sockets or network.

import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import {
  ImperialClient,
  ImperialMarketStream,
  type FetchImplementation,
  type ImperialClientEvent,
  type MarketStreamConnector,
} from "@the-chop/imperial-client";
import Fastify, { type FastifyInstance } from "fastify";
import { ImperialSessionGateway } from "./auth/imperial-session-gateway.js";
import { SignInBudget } from "./auth/sign-in-budget.js";
import type { ChopApiConfig } from "./config/env.js";
import { HaltCache } from "./market-data/halt-cache.js";
import { MarketDataService } from "./market-data/market-data-service.js";
import { FundsService } from "./funds/funds-service.js";
import { SolanaRpcClient, USDC_MAINNET_MINT } from "./funds/solana-rpc.js";
import { TransferRegistry } from "./funds/transfer-registry.js";
import { accountRoutes } from "./routes/account.js";
import { authRoutes } from "./routes/auth.js";
import { fundsRoutes } from "./routes/funds.js";
import { healthRoutes } from "./routes/health.js";
import { marketRoutes } from "./routes/markets.js";
import { tradingRoutes } from "./routes/trading.js";
import { BuilderFeeVerifier } from "./trading/builder-fee-status.js";
import { OrderSubmissionGuard } from "./trading/submission-guard.js";
import { TradingGateway } from "./trading/trading-gateway.js";

export interface ErrorResponse {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

/**
 * Log paths that must never reach log output. From T4 onward the browser sends the user's Imperial JWT
 * in the Authorization header on every account and trading call, and sign-in returns it in `session.jwt`; the
 * plan forbids logging or persisting it. Fastify's default serializers omit headers and bodies, so this is a
 * second line of defence for any code that logs a raw request, headers object or session.
 */
const REDACTED_LOG_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
  "authorization",
  "jwt",
  "*.jwt",
  "session.jwt",
  "*.session.jwt",
];

/**
 * Extracts an HTTP status, error code and message from whatever was thrown. Fastify types handler errors
 * as `unknown` because plugins and user code can throw non-Error values. Anything without a 4xx/5xx
 * status is treated as an internal error.
 */
function describeError(error: unknown): { statusCode: number; code: string; message: string } {
  const fields: { statusCode?: unknown; code?: unknown } =
    typeof error === "object" && error !== null ? error : {};
  const statusCode =
    typeof fields.statusCode === "number" && fields.statusCode >= 400 && fields.statusCode <= 599
      ? fields.statusCode
      : 500;
  return {
    statusCode,
    code: typeof fields.code === "string" ? fields.code : "INTERNAL_ERROR",
    message: error instanceof Error ? error.message : "Unexpected error",
  };
}

/** Everything chop-api uses to reach Imperial. Production passes the real ones (see index.ts); tests pass fakes. */
export interface ServerDependencies {
  /** fetch used by ImperialClient for REST calls. */
  readonly fetch: FetchImplementation;
  /** fetch used for Solana JSON-RPC calls (deposit and withdraw); defaults to `fetch` above. */
  readonly solanaRpcFetch?: FetchImplementation;
  /** Opens the /ws/market socket. Ignored when CHOP_API_MARKET_STREAM_ENABLED is false. */
  readonly streamConnector: MarketStreamConnector;
  /** Clock for caches, freshness and sign-in nonces; defaults to Date.now. */
  readonly now?: () => number;
  /** Where log lines go; defaults to stdout. Tests pass a capture stream to prove the JWT is never logged. */
  readonly logDestination?: { write(line: string): void };
}

/**
 * Retries for market-data GETs. The refresh loop retries on its own schedule, so one quick retry is enough and
 * keeps a failing Imperial from multiplying chop-api's request rate.
 */
const MARKET_DATA_RETRY_POLICY = { maxRetries: 1 } as const;

function logImperialEvent(app: FastifyInstance, event: ImperialClientEvent): void {
  switch (event.type) {
    case "request_completed":
      app.log.debug(event, "imperial request completed");
      return;
    case "retry_scheduled":
      app.log.info(event, "imperial request retry scheduled");
      return;
    case "rate_limit_wait":
      app.log.info(event, "imperial request waiting for the client-side rate limit");
      return;
  }
}

export async function buildServer(
  config: ChopApiConfig,
  dependencies: ServerDependencies,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: { paths: REDACTED_LOG_PATHS, censor: "[redacted]" },
      ...(dependencies.logDestination === undefined ? {} : { stream: dependencies.logDestination }),
    },
    trustProxy: config.server.trustProxy,
  });

  // [Assumption] The browser talks only to chop-api and never to Imperial directly, because Imperial's
  // CORS policy for third-party origins is unconfirmed (plan section 7, question 4 [Open]).
  // [Open] The front-end origin depends on hosting at snibbu.fun/chop or chop.snibbu.fun, so origins are
  // configured per deployment through CHOP_API_ALLOWED_ORIGINS rather than hard-coded.
  // The JWT travels in the Authorization header, not a cookie, so credentialed CORS is not needed.
  await app.register(cors, {
    origin: [...config.cors.allowedOrigins],
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    // Retry-After is not a CORS-safelisted response header, so without this the browser hides it: the DataChip
    // poller could not wait out a 429 and the sign-in step could not show its countdown after a 429 or 503.
    exposedHeaders: ["Retry-After"],
    credentials: false,
    maxAge: 600,
  });

  app.setNotFoundHandler((request, reply) => {
    const body: ErrorResponse = {
      error: { code: "NOT_FOUND", message: `Route ${request.method} ${request.url} not found` },
    };
    return reply.code(404).send(body);
  });

  app.setErrorHandler((error, request, reply) => {
    const { statusCode, code, message } = describeError(error);
    const isClientError = statusCode < 500;

    if (isClientError) {
      request.log.info({ err: error, statusCode }, "request rejected");
    } else {
      request.log.error({ err: error }, "request failed");
    }

    // Client errors (validation, bad input) are safe to echo. Server errors return a generic message so
    // internal details never reach the browser.
    const body: ErrorResponse = {
      error: isClientError
        ? { code, message }
        : { code: "INTERNAL_ERROR", message: "Internal server error" },
    };
    return reply.code(statusCode).send(body);
  });

  // Per-visitor limit. Behind the reverse proxy CHOP_API_TRUST_PROXY must be true so request.ip is the visitor,
  // not the proxy (otherwise every visitor shares one bucket). The in-memory store suits one chop-api process;
  // [Assumption] T13 deploys a single process. Several processes would need a shared store such as Redis.
  await app.register(rateLimit, {
    global: true,
    max: config.visitorRateLimit.requestsPerMinute,
    timeWindow: 60_000,
    cache: 20_000,
    errorResponseBuilder: (_request, context) => ({
      statusCode: context.statusCode,
      code: "RATE_LIMITED",
      message: `Too many requests; retry in ${context.after}`,
    }),
  });

  const now = dependencies.now ?? Date.now;
  const marketDataLogger = app.log.child({ component: "market-data" });
  const imperialClient = new ImperialClient({
    baseUrl: config.marketData.imperialBaseUrl,
    fetch: dependencies.fetch,
    retryPolicy: MARKET_DATA_RETRY_POLICY,
    now,
    onEvent: (event) => {
      logImperialEvent(app, event);
    },
  });

  const marketData = new MarketDataService({
    config: config.marketData,
    marketList: imperialClient,
    createStream: config.marketData.streamEnabled
      ? (onEvent) =>
          new ImperialMarketStream({
            baseUrl: config.marketData.imperialBaseUrl,
            connector: dependencies.streamConnector,
            onEvent,
            now,
          })
      : null,
    logger: marketDataLogger,
    now,
  });
  const halts = new HaltCache({
    source: imperialClient,
    isListed: (symbol) => marketData.isListed(symbol),
    ttlMilliseconds: config.marketData.haltCacheMilliseconds,
    upstreamRequestsPerMinute: config.marketData.haltUpstreamRequestsPerMinute,
    logger: marketDataLogger,
    now,
  });

  // Start fetching once the server is ready (listen() or the first inject()), stop on close so no timer or socket
  // keeps the process alive.
  app.addHook("onReady", () => {
    marketData.start();
    return Promise.resolve();
  });
  app.addHook("onClose", () => {
    marketData.stop();
    halts.stop();
    return Promise.resolve();
  });

  await app.register(healthRoutes, { marketData });
  await app.register(marketRoutes, { marketData, halts });

  // Sign-in and account reads share the market-data ImperialClient on purpose: its token bucket then sees every
  // unsigned call from this server IP (market data, /mobile/connect, /mobile/exchange) and keys signed calls
  // (balances, revoke) per wallet, matching how Imperial counts them.
  const sessionGateway = new ImperialSessionGateway(imperialClient);
  await app.register(authRoutes, {
    gateway: sessionGateway,
    budget: new SignInBudget(config.auth.signInUpstreamPerMinute, now),
    config: config.auth,
    now,
  });
  await app.register(accountRoutes, { gateway: sessionGateway });

  // Deposit and withdraw (T5). Imperial calls here are signed (the user's JWT), so they count against each wallet's
  // budget, not the server IP's; the shared client keeps one token bucket per wallet across sign-in and funds.
  const funds = new FundsService({
    imperial: imperialClient,
    rpc: new SolanaRpcClient({
      url: config.funds.solanaRpcUrl,
      fetch: dependencies.solanaRpcFetch ?? dependencies.fetch,
    }),
    registry: new TransferRegistry({ now }),
    usdcMint: USDC_MAINNET_MINT,
  });
  await app.register(fundsRoutes, { funds, config: config.funds });

  // Order ticket (T6). Trading calls carry the trader's JWT, so Imperial meters them per wallet; the only unsigned
  // call is the builder summary check (once per 10 minutes), which fits inside the server IP's spare budget.
  const builderFee = new BuilderFeeVerifier({
    source: imperialClient,
    builderCode: config.trading.builderCode,
    expectedFeeBps: config.trading.expectedBuilderFeeBps,
    logger: app.log.child({ component: "builder-fee" }),
    now,
  });
  app.addHook("onReady", () => {
    builderFee.start();
    return Promise.resolve();
  });
  app.addHook("onClose", () => {
    builderFee.stop();
    return Promise.resolve();
  });
  await app.register(tradingRoutes, {
    gateway: new TradingGateway(imperialClient, config.trading.orderTimeoutMilliseconds),
    marketData,
    builderFee,
    guard: new OrderSubmissionGuard(now),
    config: config.trading,
    now,
  });

  return app;
}
