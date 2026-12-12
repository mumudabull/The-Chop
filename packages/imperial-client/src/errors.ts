// File: packages/imperial-client/src/errors.ts
// Purpose: the client's error model. Every way an Imperial call can fail is mapped to one member of the
// ImperialFailure discriminated union and thrown as an ImperialApiError. Imperial's own refusal messages are
// carried verbatim (needed by T6), and nothing in an error can ever contain the caller's JWT.

import type { ImperialHttpMethod } from "./operation-types.js";

/** Which request produced the failure. The path is the spec's template, so wallet addresses are not embedded. */
export interface ImperialOperationReference {
  readonly method: ImperialHttpMethod;
  readonly pathTemplate: string;
}

interface FailureBase {
  readonly operation: ImperialOperationReference;
  /** How many HTTP attempts were made, including retries. Zero when the request never left the client. */
  readonly attempts: number;
  /** Human-readable summary, safe to log. Never contains the JWT. */
  readonly message: string;
}

/**
 * The connection failed before an HTTP response arrived (DNS, TLS, reset). For a non-idempotent request the
 * server may still have processed it, so `outcomeUnknown` is true and the caller must re-read state
 * (GET /positions, GET /orders) before trying again.
 */
export interface NetworkFailure extends FailureBase {
  readonly kind: "network";
  readonly outcomeUnknown: boolean;
  readonly causeName: string;
}

/** No response within the timeout. Same `outcomeUnknown` meaning as NetworkFailure. */
export interface TimeoutFailure extends FailureBase {
  readonly kind: "timeout";
  readonly timeoutMilliseconds: number;
  readonly outcomeUnknown: boolean;
}

/** The caller's own AbortSignal fired. Never retried. */
export interface AbortedFailure extends FailureBase {
  readonly kind: "aborted";
  readonly outcomeUnknown: boolean;
}

/**
 * Over Imperial's request budget. `source: "imperial"` is a real HTTP 429; `source: "client"` means the
 * client-side token bucket refused to wait that long, so nothing was sent.
 */
export interface RateLimitedFailure extends FailureBase {
  readonly kind: "rate_limited";
  readonly source: "imperial" | "client";
  /** Seconds until a retry is expected to be accepted, when known. */
  readonly retryAfterSeconds: number | null;
}

/** HTTP 401 or 403: missing, expired or revoked JWT, or a JWT whose wallet claim does not match the request. */
export interface UnauthorizedFailure extends FailureBase {
  readonly kind: "unauthorized";
  readonly status: number;
  /** Imperial's message, verbatim, when it sent one. */
  readonly imperialMessage: string | null;
}

/** HTTP 4xx for malformed input that Imperial refused before evaluating it (no machine-readable errorCode). */
export interface ValidationFailure extends FailureBase {
  readonly kind: "validation";
  readonly status: number;
  readonly imperialMessage: string | null;
}

/** HTTP 404: the market, order, lifecycle or builder code does not exist. */
export interface NotFoundFailure extends FailureBase {
  readonly kind: "not_found";
  readonly status: number;
  readonly imperialMessage: string | null;
}

/**
 * Imperial understood the request and refused it. Raised for:
 * - HTTP 200 order responses with `success: false` (Imperial answers order mutations with 200 even when
 *   rejected; see the spec's "Responses and errors" section), and
 * - HTTP 4xx answers that carry a stable `errorCode` (for example `MarginModeSeatMismatch`) or HTTP 409.
 *
 * `imperialMessage` must be shown to the user unchanged (passdown section 4, "Imperial refusal messages shown
 * verbatim").
 */
export interface ImperialRefusalFailure extends FailureBase {
  readonly kind: "imperial_refusal";
  readonly status: number;
  readonly imperialMessage: string | null;
  readonly errorCode: string | null;
  /** Imperial's structured `errorDetails` object, passed through untouched for the UI to interpret. */
  readonly errorDetails: Readonly<Record<string, unknown>> | null;
  /** `submissionOutcome` from an order response, when present (for example "rejected" or "unknown"). */
  readonly submissionOutcome: string | null;
  /**
   * True when Imperial says the order was sent but its result was not seen (`submissionOutcome: "unknown"`).
   * Such an order may still open and must never be sent again; re-read /positions and /orders instead.
   */
  readonly mayHaveExecuted: boolean;
}

/** HTTP 5xx: Imperial itself failed. GETs are retried before this is raised. */
export interface ServerFailure extends FailureBase {
  readonly kind: "server";
  readonly status: number;
  readonly imperialMessage: string | null;
  readonly retryAfterSeconds: number | null;
}

/** A response that does not match what the spec promises (not JSON, unexpected status, failed validation). */
export interface InvalidResponseFailure extends FailureBase {
  readonly kind: "invalid_response";
  readonly status: number;
}

export type ImperialFailure =
  | NetworkFailure
  | TimeoutFailure
  | AbortedFailure
  | RateLimitedFailure
  | UnauthorizedFailure
  | ValidationFailure
  | NotFoundFailure
  | ImperialRefusalFailure
  | ServerFailure
  | InvalidResponseFailure;

export type ImperialFailureKind = ImperialFailure["kind"];

/**
 * The single error type the client throws. Callers branch on `error.failure.kind`; the switch is exhaustive
 * under the repo's lint rules, so adding a kind forces every handler to be updated.
 */
export class ImperialApiError extends Error {
  readonly failure: ImperialFailure;

  constructor(failure: ImperialFailure) {
    super(failure.message);
    this.name = "ImperialApiError";
    this.failure = failure;
  }

  get kind(): ImperialFailureKind {
    return this.failure.kind;
  }

  /** Structured form for loggers. Contains only the failure record, which never includes headers or the JWT. */
  toJSON(): { name: string; message: string; failure: ImperialFailure } {
    return { name: this.name, message: this.message, failure: this.failure };
  }
}

export function isImperialApiError(value: unknown): value is ImperialApiError {
  return value instanceof ImperialApiError;
}

const REDACTION_MARKER = "[redacted]";

/**
 * Removes every occurrence of each secret from a piece of text. Applied to anything that might echo request
 * data (for example a transport error message) before it is stored on an error.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  let redacted = text;
  for (const secret of secrets) {
    // A one-character "secret" would shred the message; real JWTs are hundreds of characters long.
    if (secret.length >= 8) {
      redacted = redacted.split(secret).join(REDACTION_MARKER);
    }
  }
  return redacted;
}

/**
 * Applies redactSecrets to every string inside a parsed JSON value (object keys included), returning a new value.
 * Used on Imperial error bodies before any part of them is stored on an error.
 */
export function redactSecretsDeep(value: unknown, secrets: readonly string[]): unknown {
  if (secrets.length === 0) {
    return value;
  }
  if (typeof value === "string") {
    return redactSecrets(value, secrets);
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => redactSecretsDeep(item, secrets));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        redactSecrets(key, secrets),
        redactSecretsDeep(item, secrets),
      ]),
    );
  }
  return value;
}

/** Fields Imperial puts in error bodies. The spec documents them in prose only, so they are read defensively. */
export interface ImperialErrorBodyFields {
  readonly message: string | null;
  readonly errorCode: string | null;
  readonly errorDetails: Readonly<Record<string, unknown>> | null;
  readonly retryAfterSeconds: number | null;
  readonly submissionOutcome: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readNonNegativeNumber(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Extracts Imperial's error fields from a parsed body.
 *
 * [Assumption] Error bodies are not described by a schema in openapi.json (every non-2xx response has no
 * content type). The field names come from the spec's prose: `{ "error": "..." }` on auth failures,
 * `error` + `errorCode` + `errorDetails` (UserErrorDetails, with `retryAfterSecs`) on refusals, and
 * `{ "error": "rate_limited", "retry_after_seconds": N }` on 429. `message` is accepted as a fallback.
 */
export function readImperialErrorBody(body: unknown): ImperialErrorBodyFields {
  if (!isRecord(body)) {
    return {
      message: null,
      errorCode: null,
      errorDetails: null,
      retryAfterSeconds: null,
      submissionOutcome: null,
    };
  }
  const errorDetails = isRecord(body["errorDetails"]) ? body["errorDetails"] : null;
  const retryAfterSeconds =
    readNonNegativeNumber(body, "retry_after_seconds") ??
    (errorDetails === null ? null : readNonNegativeNumber(errorDetails, "retryAfterSecs"));
  return {
    message: readString(body, "error") ?? readString(body, "message"),
    errorCode: readString(body, "errorCode"),
    errorDetails,
    retryAfterSeconds,
    submissionOutcome: readString(body, "submissionOutcome"),
  };
}
