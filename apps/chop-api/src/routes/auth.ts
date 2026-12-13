// File: apps/chop-api/src/routes/auth.ts
// Purpose: wallet sign-in routes (T4). GET /v1/auth/nonce issues the timestamp nonce from chop-api's clock;
// POST /v1/auth/sign-in checks the signed message and forwards it to Imperial's /mobile/connect and
// /mobile/exchange, returning the JWT to the browser, which keeps it in memory only; POST /v1/auth/sign-out revokes
// it at Imperial. Every answer is `cache-control: no-store`, and the JWT is never logged or kept by chop-api.

import { isImperialApiError } from "@the-chop/imperial-client";
import type { FastifyPluginCallback, FastifyReply } from "fastify";
import { z } from "zod";
import type { AuthConfig } from "../config/env.js";
import type { ErrorResponse } from "../server.js";
import { readBearerToken } from "../auth/bearer-token.js";
import {
  IMPERIAL_UNAVAILABLE_REPLY,
  replyForTransportFailure,
  type FailureReply,
} from "../auth/imperial-failure-reply.js";
import {
  SignInStepError,
  type ImperialSessionGateway,
  type IssuedSession,
} from "../auth/imperial-session-gateway.js";
import type { SignInBudget } from "../auth/sign-in-budget.js";
import {
  NONCE_LIFETIME_MILLISECONDS,
  SIGN_IN_MESSAGE_PREFIX,
  checkSignInRequest,
  decodeWalletPublicKey,
  type SignInCheckFailure,
} from "../auth/sign-in-message.js";

export interface AuthRoutesOptions {
  readonly gateway: ImperialSessionGateway;
  readonly budget: SignInBudget;
  readonly config: AuthConfig;
  readonly now: () => number;
}

/** GET /v1/auth/nonce */
export interface NonceResponse {
  /** Unix milliseconds as digits; goes at the end of the sign-in message. */
  readonly nonce: string;
  /** The fixed start of the message: `imperial:mobile-connect:`. The browser appends `{wallet}:{nonce}`. */
  readonly messagePrefix: string;
  /** Imperial refuses the nonce this long after it was issued. */
  readonly validForSeconds: number;
}

/** POST /v1/auth/sign-in */
export interface SignInResponse {
  readonly session: IssuedSession;
}

/** POST /v1/auth/sign-out */
export interface SignOutResponse {
  /** `already_invalid` when Imperial no longer accepted the JWT (expired or revoked earlier). */
  readonly status: "revoked" | "already_invalid";
}

/** Imperial refuses connect bodies over 4 KiB; a real one is about 250 bytes. */
const AUTH_BODY_LIMIT_BYTES = 4_096;

const signInBodySchema = z.strictObject({
  wallet: z.string().min(32).max(44),
  // prefix (24) + wallet (up to 44) + ":" + nonce (up to 13)
  message: z.string().min(1).max(128),
  // base58 of 64 bytes is at most 88 characters
  signature: z.string().min(1).max(100),
});

const signOutBodySchema = z.strictObject({
  wallet: z.string().min(32).max(44),
});

const NO_STORE_HEADERS = { "cache-control": "no-store", pragma: "no-cache" } as const;

function sendFailure(reply: FastifyReply, failure: FailureReply): FastifyReply {
  if (failure.retryAfterSeconds !== undefined) {
    void reply.header("retry-after", String(failure.retryAfterSeconds));
  }
  const body: ErrorResponse = { error: { code: failure.code, message: failure.message } };
  return reply.code(failure.statusCode).headers(NO_STORE_HEADERS).send(body);
}

/** Specific reasons for requests refused before Imperial is called. */
function replyForCheckFailure(failure: SignInCheckFailure): FailureReply {
  switch (failure.reason) {
    case "invalid_wallet":
      return {
        statusCode: 400,
        code: "INVALID_WALLET",
        message: "The wallet address is not a Solana public key.",
      };
    case "invalid_signature_encoding":
      return {
        statusCode: 400,
        code: "INVALID_SIGNATURE",
        message: "The signature is not a base58 ed25519 signature.",
      };
    case "message_mismatch":
      return {
        statusCode: 400,
        code: "SIGN_IN_MESSAGE_MISMATCH",
        message: "The signed text is not the sign-in message for this wallet.",
      };
    case "nonce_expired":
      return {
        statusCode: 400,
        code: "SIGN_IN_MESSAGE_EXPIRED",
        message: "This sign-in message is too old. Sign a new one.",
      };
    case "nonce_in_future":
      return {
        statusCode: 400,
        code: "SIGN_IN_MESSAGE_NOT_YET_VALID",
        message: "This sign-in message is not valid yet. Sign a new one.",
      };
    case "signature_mismatch":
      return {
        statusCode: 401,
        code: "SIGNATURE_MISMATCH",
        message: "The signature does not match this wallet and message.",
      };
  }
}

/** Phrases an Imperial failure during sign-in; Imperial's 400 reasons are shown verbatim. */
function replyForSignInStepError(error: SignInStepError): FailureReply {
  const { failure } = error;
  if (error.step === "exchange" && failure.kind !== "rate_limited") {
    // The connect code was issued but not redeemed, or its answer was lost or unusable. The code is single-use and
    // the message's nonce is spent, so the only way forward is a fresh signature, whatever the cause.
    return {
      statusCode: 502,
      code: "SIGN_IN_INCOMPLETE",
      message: "Imperial did not finish the sign-in. Sign a new message and try again.",
    };
  }
  const transportReply = replyForTransportFailure(failure);
  if (transportReply !== null) {
    return transportReply;
  }
  switch (failure.kind) {
    case "unauthorized":
      // Imperial answers a bad signature, a stale nonce and a replay with the same opaque 401. chop-api has
      // already checked the signature and the nonce's age, so a replay is the likely cause.
      return {
        statusCode: 401,
        code: "SIGN_IN_REJECTED",
        message: "Imperial did not accept this sign-in. Sign a new message and try again.",
      };
    case "validation":
    case "imperial_refusal":
    case "not_found":
      return {
        statusCode: 400,
        code: "SIGN_IN_REFUSED",
        message: failure.imperialMessage ?? "Imperial refused this sign-in request.",
      };
    // Handled by replyForTransportFailure above; listed so the switch stays exhaustive.
    case "rate_limited":
    case "timeout":
    case "network":
    case "aborted":
    case "server":
    case "invalid_response":
      return IMPERIAL_UNAVAILABLE_REPLY;
  }
}

export const authRoutes: FastifyPluginCallback<AuthRoutesOptions> = (app, options, done) => {
  const { gateway, budget, config, now } = options;

  app.get("/v1/auth/nonce", (_request, reply) => {
    void reply.headers(NO_STORE_HEADERS);
    const body: NonceResponse = {
      nonce: String(Math.floor(now())),
      messagePrefix: SIGN_IN_MESSAGE_PREFIX,
      validForSeconds: NONCE_LIFETIME_MILLISECONDS / 1000,
    };
    return body;
  });

  app.post(
    "/v1/auth/sign-in",
    {
      bodyLimit: AUTH_BODY_LIMIT_BYTES,
      config: {
        rateLimit: { max: config.signInRequestsPerVisitorPerMinute, timeWindow: 60_000 },
      },
    },
    async (request, reply) => {
      const parsed = signInBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return sendFailure(reply, {
          statusCode: 400,
          code: "INVALID_SIGN_IN_REQUEST",
          message: "Send wallet, message and signature as strings.",
        });
      }

      const check = checkSignInRequest(parsed.data, now());
      if (!check.ok) {
        request.log.info({ reason: check.reason }, "sign-in refused before Imperial");
        return sendFailure(reply, replyForCheckFailure(check));
      }

      const retryAfterSeconds = budget.tryTake();
      if (retryAfterSeconds !== null) {
        request.log.warn({ retryAfterSeconds }, "sign-in upstream budget exhausted");
        return sendFailure(reply, {
          statusCode: 503,
          code: "SIGN_IN_BUSY",
          message: "Sign-in is busy right now. Try again shortly.",
          retryAfterSeconds,
        });
      }

      try {
        const session = await gateway.signIn(parsed.data);
        // Logged without the JWT. The wallet is a public key, needed to trace a user's report.
        request.log.info({ wallet: session.wallet, expiresAt: session.expiresAt }, "signed in");
        void reply.headers(NO_STORE_HEADERS);
        const body: SignInResponse = { session };
        return body;
      } catch (error: unknown) {
        if (!(error instanceof SignInStepError)) {
          throw error;
        }
        // failure.message is scrubbed by the client and never contains the JWT.
        request.log.info(
          { step: error.step, kind: error.failure.kind, detail: error.failure.message },
          "sign-in refused by Imperial or failed upstream",
        );
        return sendFailure(reply, replyForSignInStepError(error));
      }
    },
  );

  app.post("/v1/auth/sign-out", { bodyLimit: AUTH_BODY_LIMIT_BYTES }, async (request, reply) => {
    const jwt = readBearerToken(request.headers.authorization);
    const parsed = signOutBodySchema.safeParse(request.body);
    if (jwt === null) {
      return sendFailure(reply, {
        statusCode: 401,
        code: "MISSING_SESSION",
        message: "Send the session as an Authorization Bearer token.",
      });
    }
    if (!parsed.success || decodeWalletPublicKey(parsed.data.wallet) === null) {
      return sendFailure(reply, {
        statusCode: 400,
        code: "INVALID_WALLET",
        message: "The wallet address is not a Solana public key.",
      });
    }

    try {
      await gateway.revoke({ jwt, wallet: parsed.data.wallet });
      void reply.headers(NO_STORE_HEADERS);
      const body: SignOutResponse = { status: "revoked" };
      return body;
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      const { failure } = error;
      if (failure.kind === "unauthorized") {
        // Already expired or revoked: the session is over either way.
        void reply.headers(NO_STORE_HEADERS);
        const body: SignOutResponse = { status: "already_invalid" };
        return body;
      }
      request.log.info({ kind: failure.kind, detail: failure.message }, "sign-out failed upstream");
      return sendFailure(reply, replyForTransportFailure(failure) ?? IMPERIAL_UNAVAILABLE_REPLY);
    }
  });

  done();
};
