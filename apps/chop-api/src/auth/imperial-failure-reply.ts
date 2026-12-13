// File: apps/chop-api/src/auth/imperial-failure-reply.ts
// Purpose: turns a failed Imperial call on the sign-in and account routes into chop-api's error shape: an HTTP
// status, a stable code the web app branches on, a message safe to show, and a Retry-After when one is known.
// Imperial's own text is passed through verbatim only where it explains a refusal (passdown: refusals verbatim);
// transport details never reach the browser.

import type { ImperialFailure } from "@the-chop/imperial-client";

export interface FailureReply {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string;
  readonly retryAfterSeconds?: number;
}

/** Generic reply when Imperial could not be reached or answered something unusable. */
export const IMPERIAL_UNAVAILABLE_REPLY: FailureReply = {
  statusCode: 502,
  code: "IMPERIAL_UNAVAILABLE",
  message: "Imperial could not be reached. Try again in a moment.",
};

/**
 * Maps the failures every forwarded call shares: rate limits, timeouts and transport or server errors. Returns
 * null for the kinds the caller must phrase itself (unauthorized, validation, refusal, not found).
 */
export function replyForTransportFailure(failure: ImperialFailure): FailureReply | null {
  switch (failure.kind) {
    case "rate_limited":
      return {
        statusCode: 429,
        code: "UPSTREAM_RATE_LIMITED",
        message: "Imperial is limiting requests right now. Try again shortly.",
        ...(failure.retryAfterSeconds === null
          ? {}
          : { retryAfterSeconds: Math.max(1, Math.ceil(failure.retryAfterSeconds)) }),
      };
    case "timeout":
      return {
        statusCode: 504,
        code: "IMPERIAL_TIMEOUT",
        message: "Imperial did not answer in time. Try again in a moment.",
      };
    case "network":
    case "aborted":
    case "server":
    case "invalid_response":
      return IMPERIAL_UNAVAILABLE_REPLY;
    case "unauthorized":
    case "validation":
    case "not_found":
    case "imperial_refusal":
      return null;
  }
}
