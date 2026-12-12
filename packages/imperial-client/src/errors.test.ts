// File: packages/imperial-client/src/errors.test.ts
// Purpose: unit tests for Imperial error-body parsing, secret redaction and ImperialApiError serialization.

import { describe, expect, it } from "vitest";
import {
  ImperialApiError,
  isImperialApiError,
  readImperialErrorBody,
  redactSecrets,
  redactSecretsDeep,
} from "./errors.js";

describe("readImperialErrorBody", () => {
  it("reads a refusal with error, errorCode and errorDetails", () => {
    expect(
      readImperialErrorBody({
        error: "Try again shortly.",
        errorCode: "MarginModeUnavailable",
        errorDetails: { retryAfterSecs: 4 },
      }),
    ).toEqual({
      message: "Try again shortly.",
      errorCode: "MarginModeUnavailable",
      errorDetails: { retryAfterSecs: 4 },
      retryAfterSeconds: 4,
      submissionOutcome: null,
    });
  });

  it("reads Imperial's 429 body", () => {
    expect(readImperialErrorBody({ error: "rate_limited", retry_after_seconds: 12 })).toMatchObject(
      {
        message: "rate_limited",
        retryAfterSeconds: 12,
      },
    );
  });

  it("falls back to `message` and ignores wrongly typed fields", () => {
    expect(
      readImperialErrorBody({ message: "Bad request", errorCode: 7, retry_after_seconds: -1 }),
    ).toEqual({
      message: "Bad request",
      errorCode: null,
      errorDetails: null,
      retryAfterSeconds: null,
      submissionOutcome: null,
    });
  });

  it("returns empty fields for non-object bodies", () => {
    for (const body of [undefined, null, "text", 42, ["error"]]) {
      expect(readImperialErrorBody(body).message).toBeNull();
    }
  });
});

describe("redactSecrets", () => {
  it("removes every occurrence of each secret", () => {
    const secret = "abcdefghijklmnop";
    expect(redactSecrets(`a ${secret} b ${secret}`, [secret])).toBe("a [redacted] b [redacted]");
  });

  it("does not shred text over very short values", () => {
    expect(redactSecrets("a b c", ["a"])).toBe("a b c");
  });
});

describe("redactSecretsDeep", () => {
  it("scrubs nested strings and keys and leaves other values alone", () => {
    const secret = "abcdefghijklmnop";
    expect(
      redactSecretsDeep({ a: [secret, 1, null, true], [secret]: { b: `x${secret}` } }, [secret]),
    ).toEqual({ a: ["[redacted]", 1, null, true], "[redacted]": { b: "x[redacted]" } });
  });
});

describe("ImperialApiError", () => {
  it("exposes the failure kind and serializes only the failure record", () => {
    const error = new ImperialApiError({
      kind: "not_found",
      operation: { method: "get", pathTemplate: "/api/v1/mobile/builder/summary" },
      attempts: 1,
      status: 404,
      imperialMessage: "Unknown code",
      message: "GET /api/v1/mobile/builder/summary found nothing: HTTP 404",
    });

    expect(error.kind).toBe("not_found");
    expect(isImperialApiError(error)).toBe(true);
    expect(isImperialApiError(new Error("x"))).toBe(false);
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      name: "ImperialApiError",
      message: "GET /api/v1/mobile/builder/summary found nothing: HTTP 404",
      failure: error.failure,
    });
  });
});
