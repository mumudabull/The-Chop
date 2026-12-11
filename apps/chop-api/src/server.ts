// File: apps/chop-api/src/server.ts
// Purpose: builds the chop-api Fastify instance (logging, CORS, error handling, routes) from a validated
// config. Kept separate from the process entry point so tests can drive it with `inject()` without a socket.

import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import type { ChopApiConfig } from "./config/env.js";
import { healthRoutes } from "./routes/health.js";

export interface ErrorResponse {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

/**
 * Log paths that must never reach log output. From T4 onward the browser sends the user's Imperial JWT
 * in the Authorization header on every trading call; the plan forbids logging or persisting it.
 * Fastify's default request serializer omits headers, so this is a second line of defence for any
 * code that logs a raw request or headers object.
 */
const REDACTED_LOG_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
  "authorization",
  "jwt",
  "*.jwt",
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

export async function buildServer(config: ChopApiConfig): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: { paths: REDACTED_LOG_PATHS, censor: "[redacted]" },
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

  await app.register(healthRoutes);

  return app;
}
