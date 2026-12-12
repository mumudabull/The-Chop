// File: packages/imperial-client/src/retry-policy.ts
// Purpose: decides whether and when a failed Imperial request is retried: exponential backoff with full
// jitter, Retry-After parsing, and the rule that only idempotent GETs are ever retried automatically.

import type { ImperialHttpMethod } from "./operation-types.js";

export interface RetryPolicyOptions {
  /** Retries after the first attempt, for idempotent GETs. Total attempts = maxRetries + 1. */
  readonly maxRetries: number;
  /** Backoff before the first retry, before jitter. */
  readonly baseDelayMilliseconds: number;
  /** Upper bound for any computed backoff, before jitter. */
  readonly maxDelayMilliseconds: number;
  /**
   * The longest Retry-After the client will wait out on its own. A longer one is surfaced to the caller as a
   * rate_limited or server failure instead of holding the request open.
   */
  readonly maxRetryAfterMilliseconds: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicyOptions = {
  maxRetries: 3,
  baseDelayMilliseconds: 250,
  maxDelayMilliseconds: 4_000,
  maxRetryAfterMilliseconds: 10_000,
};

/** HTTP statuses that indicate a transient Imperial-side problem worth retrying on an idempotent request. */
const RETRYABLE_SERVER_STATUSES: ReadonlySet<number> = new Set([500, 502, 503, 504]);

/**
 * Only GETs are idempotent in Imperial's API. Every POST and PUT either moves money, places or edits an order,
 * or changes account state, so a blind retry could double-fill an order (passdown section 5, T2: "Never
 * auto-retry POST /mobile/orders or other order mutations").
 */
export function isIdempotentMethod(method: ImperialHttpMethod): boolean {
  return method === "get";
}

export function isRetryableServerStatus(status: number): boolean {
  return RETRYABLE_SERVER_STATUSES.has(status);
}

/**
 * Full-jitter exponential backoff (delay drawn uniformly from 0 to the capped exponential). Full jitter spreads
 * retries from many chop-api requests apart, so a brief Imperial outage is not followed by a synchronized burst.
 *
 * @param retryNumber 1 for the first retry, 2 for the second, and so on.
 * @param random Source of uniform numbers in [0, 1); injected so tests are deterministic.
 */
export function computeBackoffDelayMilliseconds(
  retryNumber: number,
  policy: RetryPolicyOptions,
  random: () => number,
): number {
  const exponential = policy.baseDelayMilliseconds * 2 ** Math.max(0, retryNumber - 1);
  const capped = Math.min(policy.maxDelayMilliseconds, exponential);
  return Math.floor(random() * capped);
}

/**
 * Parses an HTTP Retry-After header: either delta-seconds ("3") or an HTTP date. Returns seconds from `nowMs`,
 * never negative, or null when the header is absent or unparseable.
 */
export function parseRetryAfterSeconds(
  headerValue: string | null,
  nowMilliseconds: number,
): number | null {
  if (headerValue === null) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  // An HTTP date always names a weekday and month ("Sat, 12 Dec 2026 13:00:30 GMT"). Requiring letters stops
  // Date.parse from reading a malformed value such as "-5" as a calendar year.
  if (!/[A-Za-z]/.test(trimmed)) {
    return null;
  }
  const dateMilliseconds = Date.parse(trimmed);
  if (Number.isNaN(dateMilliseconds)) {
    return null;
  }
  return Math.max(0, Math.ceil((dateMilliseconds - nowMilliseconds) / 1000));
}
