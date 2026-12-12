// File: packages/imperial-client/src/rate-limiter.ts
// Purpose: client-side token-bucket rate limiter sized to Imperial's documented budget, keyed per wallet for
// signed calls and shared for unsigned calls, so chop-api slows itself down before Imperial answers 429.

/**
 * [Assumption] Imperial's unified limit is 600 requests per minute sustained with a burst of 120, keyed per wallet
 * when a valid JWT is present and per IP otherwise (spec "Rate limits" section and docs as read 2026-12-11/12).
 * Everything chop-api sends unsigned leaves from one server IP, so all unsigned calls share one bucket.
 */
export const IMPERIAL_DOCUMENTED_RATE_LIMIT = {
  burstCapacity: 120,
  sustainedRequestsPerMinute: 600,
} as const;

export interface TokenBucketOptions {
  /** Maximum tokens a bucket holds (the burst size). */
  readonly capacity: number;
  /** Tokens added per second (the sustained rate). */
  readonly refillTokensPerSecond: number;
  /**
   * Longest a request may wait for a token. A request that would wait longer is refused immediately so callers
   * (for example a chop-api route) can answer quickly instead of queueing indefinitely.
   */
  readonly maxWaitMilliseconds: number;
  /**
   * Upper bound on remembered buckets. When exceeded, the least recently used bucket is dropped; a dropped bucket
   * starts full again, which at worst lets that wallet burst once more and then meet Imperial's own 429.
   */
  readonly maxTrackedKeys: number;
}

export const DEFAULT_TOKEN_BUCKET_OPTIONS: TokenBucketOptions = {
  capacity: IMPERIAL_DOCUMENTED_RATE_LIMIT.burstCapacity,
  refillTokensPerSecond: IMPERIAL_DOCUMENTED_RATE_LIMIT.sustainedRequestsPerMinute / 60,
  maxWaitMilliseconds: 5_000,
  maxTrackedKeys: 10_000,
};

export type TokenReservation =
  | { readonly granted: true; readonly waitMilliseconds: number }
  | { readonly granted: false; readonly retryAfterMilliseconds: number };

interface BucketState {
  /** May go negative: each queued request reserves a future token, so waiting requests are served in order. */
  tokens: number;
  updatedAtMilliseconds: number;
  /** Set after an Imperial 429: no request for this key is released before this time. */
  blockedUntilMilliseconds: number;
}

export class TokenBucketRateLimiter {
  private readonly buckets = new Map<string, BucketState>();

  constructor(
    private readonly options: TokenBucketOptions,
    private readonly nowMilliseconds: () => number,
  ) {
    if (options.capacity < 1 || options.refillTokensPerSecond <= 0) {
      throw new RangeError("Token bucket needs capacity >= 1 and a positive refill rate");
    }
  }

  /**
   * Reserves one token for `key`. When granted, the caller must wait `waitMilliseconds` before sending; if it
   * gives up during that wait it must call `release(key)` to return the token.
   */
  reserve(key: string): TokenReservation {
    const now = this.nowMilliseconds();
    const bucket = this.touchBucket(key, now);

    const tokensAfterReservation = bucket.tokens - 1;
    // Time until the reserved token exists, at the sustained refill rate.
    const refillWaitMilliseconds =
      tokensAfterReservation >= 0
        ? 0
        : Math.ceil((-tokensAfterReservation / this.options.refillTokensPerSecond) * 1000);
    const penaltyWaitMilliseconds = Math.max(0, bucket.blockedUntilMilliseconds - now);
    const waitMilliseconds = Math.max(refillWaitMilliseconds, penaltyWaitMilliseconds);

    if (waitMilliseconds > this.options.maxWaitMilliseconds) {
      return { granted: false, retryAfterMilliseconds: waitMilliseconds };
    }
    bucket.tokens = tokensAfterReservation;
    return { granted: true, waitMilliseconds };
  }

  /** Returns a reserved token that was never used (the caller aborted while waiting). */
  release(key: string): void {
    const bucket = this.buckets.get(key);
    if (bucket !== undefined) {
      bucket.tokens = Math.min(this.options.capacity, bucket.tokens + 1);
    }
  }

  /**
   * Applies an Imperial 429: empties the bucket and blocks the key until Retry-After has passed, so the client
   * stops sending for that key instead of burning more of a budget it has already exceeded.
   */
  penalize(key: string, retryAfterMilliseconds: number): void {
    const now = this.nowMilliseconds();
    const bucket = this.touchBucket(key, now);
    bucket.tokens = Math.min(bucket.tokens, 0);
    bucket.blockedUntilMilliseconds = Math.max(
      bucket.blockedUntilMilliseconds,
      now + retryAfterMilliseconds,
    );
  }

  /**
   * Milliseconds until a 429 penalty on `key` ends (0 when none). A request that reserved its token before the
   * penalty was applied checks this after its wait, so queued traffic also honors Imperial's Retry-After.
   */
  penaltyRemainingMilliseconds(key: string): number {
    const bucket = this.buckets.get(key);
    return bucket === undefined
      ? 0
      : Math.max(0, bucket.blockedUntilMilliseconds - this.nowMilliseconds());
  }

  /** The longest wait a reservation may be granted (TokenBucketOptions.maxWaitMilliseconds). */
  get maxWaitMilliseconds(): number {
    return this.options.maxWaitMilliseconds;
  }

  get trackedKeyCount(): number {
    return this.buckets.size;
  }

  /** Fetches (or creates) a bucket, refills it for elapsed time, and marks it most recently used. */
  private touchBucket(key: string, now: number): BucketState {
    const existing = this.buckets.get(key);
    const bucket: BucketState = existing ?? {
      tokens: this.options.capacity,
      updatedAtMilliseconds: now,
      blockedUntilMilliseconds: 0,
    };
    const elapsedSeconds = Math.max(0, now - bucket.updatedAtMilliseconds) / 1000;
    bucket.tokens = Math.min(
      this.options.capacity,
      bucket.tokens + elapsedSeconds * this.options.refillTokensPerSecond,
    );
    bucket.updatedAtMilliseconds = now;

    // Map iteration order is insertion order; re-inserting moves this key to the most-recent end.
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
    while (this.buckets.size > this.options.maxTrackedKeys) {
      const leastRecentlyUsedKey = this.buckets.keys().next();
      if (leastRecentlyUsedKey.done === true) {
        break;
      }
      this.buckets.delete(leastRecentlyUsedKey.value);
    }
    return bucket;
  }
}
