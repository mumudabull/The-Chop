// File: packages/imperial-client/src/rate-limiter.test.ts
// Purpose: unit tests for the token-bucket rate limiter: burst, sustained refill, queued reservations, the
// maximum wait, Imperial 429 penalties, token release on abort, and bounded memory.

import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOKEN_BUCKET_OPTIONS,
  IMPERIAL_DOCUMENTED_RATE_LIMIT,
  TokenBucketRateLimiter,
  type TokenBucketOptions,
} from "./rate-limiter.js";

function createLimiter(overrides: Partial<TokenBucketOptions> = {}): {
  limiter: TokenBucketRateLimiter;
  advance: (milliseconds: number) => void;
} {
  let now = 0;
  const limiter = new TokenBucketRateLimiter(
    { ...DEFAULT_TOKEN_BUCKET_OPTIONS, ...overrides },
    () => now,
  );
  return {
    limiter,
    advance: (milliseconds) => {
      now += milliseconds;
    },
  };
}

describe("TokenBucketRateLimiter", () => {
  it("defaults to Imperial's documented 600 per minute with a burst of 120", () => {
    expect(DEFAULT_TOKEN_BUCKET_OPTIONS.capacity).toBe(
      IMPERIAL_DOCUMENTED_RATE_LIMIT.burstCapacity,
    );
    expect(DEFAULT_TOKEN_BUCKET_OPTIONS.refillTokensPerSecond * 60).toBe(600);
  });

  it("grants the full burst immediately, then queues at the sustained rate", () => {
    const { limiter } = createLimiter();

    for (let index = 0; index < 120; index += 1) {
      expect(limiter.reserve("unsigned")).toEqual({ granted: true, waitMilliseconds: 0 });
    }
    // 10 tokens per second: the 121st request waits 100 ms, the 122nd 200 ms.
    expect(limiter.reserve("unsigned")).toEqual({ granted: true, waitMilliseconds: 100 });
    expect(limiter.reserve("unsigned")).toEqual({ granted: true, waitMilliseconds: 200 });
  });

  it("refills over time without exceeding capacity", () => {
    const { limiter, advance } = createLimiter({ capacity: 2, refillTokensPerSecond: 1 });

    limiter.reserve("key");
    limiter.reserve("key");
    advance(60_000);
    expect(limiter.reserve("key")).toEqual({ granted: true, waitMilliseconds: 0 });
    expect(limiter.reserve("key")).toEqual({ granted: true, waitMilliseconds: 0 });
    expect(limiter.reserve("key")).toEqual({ granted: true, waitMilliseconds: 1000 });
  });

  it("refuses without consuming a token when the wait would exceed the maximum", () => {
    const { limiter, advance } = createLimiter({
      capacity: 1,
      refillTokensPerSecond: 1,
      maxWaitMilliseconds: 500,
    });

    limiter.reserve("key");
    expect(limiter.reserve("key")).toEqual({ granted: false, retryAfterMilliseconds: 1000 });
    advance(1000);
    expect(limiter.reserve("key")).toEqual({ granted: true, waitMilliseconds: 0 });
  });

  it("blocks a key until Retry-After passes after a penalty", () => {
    const { limiter, advance } = createLimiter({ maxWaitMilliseconds: 60_000 });

    limiter.penalize("wallet:a", 30_000);
    expect(limiter.reserve("wallet:a")).toEqual({ granted: true, waitMilliseconds: 30_000 });
    // Other keys are unaffected.
    expect(limiter.reserve("wallet:b")).toEqual({ granted: true, waitMilliseconds: 0 });
    advance(30_000);
    expect(limiter.reserve("wallet:a").granted).toBe(true);
  });

  it("reports the time left on a penalty", () => {
    const { limiter, advance } = createLimiter();

    expect(limiter.penaltyRemainingMilliseconds("wallet:a")).toBe(0);
    limiter.penalize("wallet:a", 1_000);
    advance(400);
    expect(limiter.penaltyRemainingMilliseconds("wallet:a")).toBe(600);
    advance(600);
    expect(limiter.penaltyRemainingMilliseconds("wallet:a")).toBe(0);
  });

  it("returns a released token", () => {
    const { limiter } = createLimiter({ capacity: 1, refillTokensPerSecond: 1 });

    limiter.reserve("key");
    limiter.release("key");
    expect(limiter.reserve("key")).toEqual({ granted: true, waitMilliseconds: 0 });
  });

  it("forgets the least recently used key past the tracking limit", () => {
    const { limiter } = createLimiter({ maxTrackedKeys: 2 });

    limiter.reserve("first");
    limiter.reserve("second");
    limiter.reserve("first");
    limiter.reserve("third");
    expect(limiter.trackedKeyCount).toBe(2);
  });

  it("rejects an unusable configuration", () => {
    expect(() => createLimiter({ capacity: 0 })).toThrow(RangeError);
    expect(() => createLimiter({ refillTokensPerSecond: 0 })).toThrow(RangeError);
  });
});
