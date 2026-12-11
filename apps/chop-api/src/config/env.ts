// File: apps/chop-api/src/config/env.ts
// Purpose: validates chop-api's environment variables once at startup and exposes them as a typed,
// immutable config object. Invalid configuration stops the process before it accepts traffic.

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
}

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
  })
  .superRefine((environment, context) => {
    if (environment.NODE_ENV !== "production") {
      return;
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
  });
}
