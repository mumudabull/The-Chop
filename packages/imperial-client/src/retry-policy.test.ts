// File: packages/imperial-client/src/retry-policy.test.ts
// Purpose: unit tests for backoff bounds, Retry-After parsing and the GET-only retry rule.

import { describe, expect, it } from "vitest";
import {
  DEFAULT_RETRY_POLICY,
  computeBackoffDelayMilliseconds,
  isIdempotentMethod,
  isRetryableServerStatus,
  parseRetryAfterSeconds,
} from "./retry-policy.js";

describe("retry policy", () => {
  it("retries GET only", () => {
    expect(isIdempotentMethod("get")).toBe(true);
    expect(isIdempotentMethod("post")).toBe(false);
    expect(isIdempotentMethod("put")).toBe(false);
  });

  it("treats 500, 502, 503 and 504 as transient", () => {
    expect([500, 501, 502, 503, 504, 505].map(isRetryableServerStatus)).toEqual([
      true,
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it("doubles the backoff ceiling per retry and caps it", () => {
    const ceiling = (retryNumber: number): number =>
      computeBackoffDelayMilliseconds(retryNumber, DEFAULT_RETRY_POLICY, () => 0.999999);
    expect([1, 2, 3, 4, 5, 6].map(ceiling)).toEqual([249, 499, 999, 1999, 3999, 3999]);
  });

  it("applies full jitter from zero", () => {
    expect(computeBackoffDelayMilliseconds(3, DEFAULT_RETRY_POLICY, () => 0)).toBe(0);
  });

  it("parses Retry-After as seconds or an HTTP date", () => {
    const now = Date.parse("2026-12-12T13:00:00Z");
    expect(parseRetryAfterSeconds("7", now)).toBe(7);
    expect(parseRetryAfterSeconds(" 0 ", now)).toBe(0);
    expect(parseRetryAfterSeconds("Sat, 12 Dec 2026 13:00:30 GMT", now)).toBe(30);
    expect(parseRetryAfterSeconds("Sat, 12 Dec 2026 12:59:00 GMT", now)).toBe(0);
    expect(parseRetryAfterSeconds("soon", now)).toBeNull();
    expect(parseRetryAfterSeconds("-5", now)).toBeNull();
    expect(parseRetryAfterSeconds(null, now)).toBeNull();
  });
});
