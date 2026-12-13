// File: apps/chop-api/src/routes/funds.ts
// Purpose: deposit and withdraw routes for the web app (T5). GET /v1/funds/overview reads what the dialog shows for
// one profile; POST /v1/funds/transfers builds a sponsored deposit or withdrawal with Imperial; POST
// /v1/funds/transfers/submit sends the wallet-signed transaction to Solana once; GET /v1/funds/transfers/:signature
// reports its confirmation. Every route needs the session (Authorization: Bearer), answers `no-store`, and phrases
// failures in chop-api's { error: { code, message } } shape with Imperial's refusal text passed through verbatim.
// Nothing here retries a fund-moving call; the JWT is forwarded per call and never logged or kept.

import { MAXIMUM_TRANSACTION_BASE64_LENGTH } from "@the-chop/imperial-client";
import type { FastifyBaseLogger, FastifyPluginCallback, FastifyReply } from "fastify";
import { z } from "zod";
import { readBearerToken } from "../auth/bearer-token.js";
import {
  IMPERIAL_UNAVAILABLE_REPLY,
  replyForTransportFailure,
  type FailureReply,
} from "../auth/imperial-failure-reply.js";
import { decodeWalletPublicKey } from "../auth/sign-in-message.js";
import type { FundsConfig } from "../config/env.js";
import {
  FundsError,
  MAXIMUM_PROFILE_INDEX,
  type BuiltTransfer,
  type FundsFailure,
  type FundsOverview,
  type FundsService,
  type SessionAuthorization,
  type SubmittedTransfer,
  type TransferStatus,
} from "../funds/funds-service.js";
import type { ErrorResponse } from "../server.js";

export interface FundsRoutesOptions {
  readonly funds: FundsService;
  readonly config: FundsConfig;
}

/** GET /v1/funds/overview */
export type FundsOverviewResponse = FundsOverview;
/** POST /v1/funds/transfers */
export type BuildTransferResponse = BuiltTransfer;
/** POST /v1/funds/transfers/submit */
export type SubmitTransferResponse = SubmittedTransfer;
/** GET /v1/funds/transfers/:signature */
export type TransferStatusResponse = TransferStatus;

const NO_STORE_HEADERS = { "cache-control": "no-store", pragma: "no-cache" } as const;
/** A submit body is a base64 transaction (at most 1,644 characters) plus a wallet address. */
const FUNDS_BODY_LIMIT_BYTES = 4_096;
/** Longest Solana node message passed to the browser; simulation errors can be long. */
const MAXIMUM_NODE_MESSAGE_LENGTH = 300;

const walletSchema = z.string().min(32).max(44);
const profileIndexSchema = z.coerce.number().int().min(0).max(MAXIMUM_PROFILE_INDEX);
const base58SignatureSchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);

const overviewQuerySchema = z.strictObject({
  wallet: walletSchema,
  profileIndex: profileIndexSchema,
});

const buildBodySchema = z.strictObject({
  wallet: walletSchema,
  mode: z.enum(["deposit", "withdraw"]),
  profileIndex: z.number().int().min(0).max(MAXIMUM_PROFILE_INDEX),
  // USDC base units (1_000_000 = 1 USDC). Imperial refuses 0; the upper bound keeps the number exact in JSON.
  amountBaseUnits: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

const submitBodySchema = z.strictObject({
  wallet: walletSchema,
  transaction: z.string().min(4).max(MAXIMUM_TRANSACTION_BASE64_LENGTH),
});

const statusQuerySchema = z.strictObject({ wallet: walletSchema });

const SESSION_INVALID_REPLY: FailureReply = {
  statusCode: 401,
  code: "SESSION_INVALID",
  message: "Your session is no longer valid. Sign the message again to continue.",
};

const SESSION_WALLET_MISMATCH_REPLY: FailureReply = {
  statusCode: 401,
  code: "SESSION_WALLET_MISMATCH",
  message: "This session belongs to a different wallet. Sign in again.",
};

function sendFailure(reply: FastifyReply, failure: FailureReply): FastifyReply {
  if (failure.retryAfterSeconds !== undefined) {
    void reply.header("retry-after", String(failure.retryAfterSeconds));
  }
  const body: ErrorResponse = { error: { code: failure.code, message: failure.message } };
  return reply.code(failure.statusCode).headers(NO_STORE_HEADERS).send(body);
}

function truncate(text: string): string {
  return text.length > MAXIMUM_NODE_MESSAGE_LENGTH
    ? `${text.slice(0, MAXIMUM_NODE_MESSAGE_LENGTH)}…`
    : text;
}

/** Turns a FundsFailure into the reply the browser sees. Imperial's refusal text is passed through unchanged. */
export function replyForFundsFailure(failure: FundsFailure): FailureReply {
  switch (failure.kind) {
    case "session_wallet_mismatch":
      return SESSION_WALLET_MISMATCH_REPLY;
    case "imperial": {
      const imperialFailure = failure.failure;
      if (imperialFailure.kind === "unauthorized") {
        return SESSION_INVALID_REPLY;
      }
      if (failure.step === "build") {
        switch (imperialFailure.kind) {
          case "imperial_refusal":
          case "validation":
            // Coded refusals (TransferExceedsBalance, SponsorshipLimit, WithdrawalBlockedByLoan, ...) and plain 400
            // reasons ("Amount must be greater than zero") both carry text written for the user: show it verbatim.
            return {
              statusCode: 422,
              code: "TRANSFER_REFUSED",
              message: imperialFailure.imperialMessage ?? "Imperial did not accept this request.",
            };
          case "server":
            // 503 RIP_DRAW_UNCONFIRMED: Cross margin may have moved into the profile, but nothing was built.
            return {
              statusCode: 502,
              code: "TRANSFER_NOT_BUILT",
              message:
                imperialFailure.imperialMessage ??
                "Imperial could not build the transaction. Nothing left your wallet. Check your balances before trying again.",
            };
          case "timeout":
          case "network":
          case "aborted":
            // The build answer was lost. No transaction reached the wallet, so nothing can have moved on chain.
            return {
              statusCode: 504,
              code: "TRANSFER_NOT_BUILT",
              message:
                "Imperial did not answer in time. Nothing was signed or sent. Check your balances, then try again.",
            };
          case "rate_limited":
          case "not_found":
          case "invalid_response":
            break;
        }
      }
      return replyForTransportFailure(imperialFailure) ?? IMPERIAL_UNAVAILABLE_REPLY;
    }
    case "unexpected_transaction":
      return {
        statusCode: 502,
        code: "UNEXPECTED_TRANSACTION",
        message:
          "Imperial returned a transaction The Chop could not verify, so it was not sent to your wallet. Nothing was moved.",
      };
    case "unknown_transfer":
      return {
        statusCode: 409,
        code: "TRANSFER_NOT_FOUND",
        message:
          "This transaction is not one The Chop prepared for this wallet in the last few minutes. Start again.",
      };
    case "invalid_transaction":
      return {
        statusCode: 400,
        code: "INVALID_TRANSACTION",
        message: "The signed transaction could not be read.",
      };
    case "signature_invalid":
      return {
        statusCode: 422,
        code: "SIGNATURE_INVALID",
        message:
          "The transaction's signatures do not verify, so it was not sent. Nothing was moved. Start again.",
      };
    case "rpc": {
      const rpcFailure = failure.failure;
      switch (rpcFailure.kind) {
        case "rpc_error":
          return {
            statusCode: 422,
            code: "TRANSACTION_REJECTED",
            message: `Solana did not accept the transaction, so nothing was moved: ${truncate(rpcFailure.message)}`,
          };
        case "http":
          return rpcFailure.status === 429
            ? {
                statusCode: 429,
                code: "SOLANA_RATE_LIMITED",
                message: "The Solana network is limiting requests right now. Try again shortly.",
                retryAfterSeconds: 5,
              }
            : {
                statusCode: 502,
                code: "SOLANA_UNAVAILABLE",
                message: "The Solana network could not be reached. Try again in a moment.",
              };
        case "network":
        case "timeout":
        case "invalid_response":
          return {
            statusCode: 502,
            code: "SOLANA_UNAVAILABLE",
            message: "The Solana network could not be reached. Try again in a moment.",
          };
      }
    }
  }
}

/** Logs what went wrong without the JWT (the failure records never hold it) and returns the reply. */
function handleFundsError(
  error: unknown,
  reply: FastifyReply,
  logger: FastifyBaseLogger,
  operation: string,
): FastifyReply {
  if (!(error instanceof FundsError)) {
    throw error;
  }
  const { failure } = error;
  logger.info(
    {
      operation,
      kind: failure.kind,
      ...(failure.kind === "imperial"
        ? {
            step: failure.step,
            imperialKind: failure.failure.kind,
            detail: failure.failure.message,
          }
        : {}),
      ...(failure.kind === "rpc"
        ? { rpcKind: failure.failure.kind, detail: failure.failure.message }
        : {}),
      ...(failure.kind === "unexpected_transaction" || failure.kind === "invalid_transaction"
        ? { detail: failure.reason }
        : {}),
    },
    "funds request failed",
  );
  return sendFailure(reply, replyForFundsFailure(failure));
}

/** The session from the Authorization header plus the wallet the browser names, or a failure reply. */
function readSession(
  authorizationHeader: string | undefined,
  wallet: string,
): SessionAuthorization | FailureReply {
  const jwt = readBearerToken(authorizationHeader);
  if (jwt === null) {
    return {
      statusCode: 401,
      code: "MISSING_SESSION",
      message: "Send the session as an Authorization Bearer token.",
    };
  }
  if (decodeWalletPublicKey(wallet) === null) {
    return {
      statusCode: 400,
      code: "INVALID_WALLET",
      message: "The wallet address is not a Solana public key.",
    };
  }
  return { jwt, wallet };
}

function isFailureReply(value: SessionAuthorization | FailureReply): value is FailureReply {
  return "statusCode" in value;
}

export const fundsRoutes: FastifyPluginCallback<FundsRoutesOptions> = (app, options, done) => {
  const { funds, config } = options;
  const transferRateLimit = {
    rateLimit: { max: config.transferRequestsPerVisitorPerMinute, timeWindow: 60_000 },
  };

  app.get("/v1/funds/overview", async (request, reply) => {
    const query = overviewQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendFailure(reply, {
        statusCode: 400,
        code: "INVALID_FUNDS_REQUEST",
        message: "Send wallet and a profileIndex from 0 to 5.",
      });
    }
    const session = readSession(request.headers.authorization, query.data.wallet);
    if (isFailureReply(session)) {
      return sendFailure(reply, session);
    }
    try {
      const body: FundsOverviewResponse = await funds.readOverview(
        session,
        query.data.profileIndex,
      );
      void reply.headers(NO_STORE_HEADERS);
      return body;
    } catch (error: unknown) {
      return handleFundsError(error, reply, request.log, "overview");
    }
  });

  app.post(
    "/v1/funds/transfers",
    { bodyLimit: FUNDS_BODY_LIMIT_BYTES, config: transferRateLimit },
    async (request, reply) => {
      const body = buildBodySchema.safeParse(request.body);
      if (!body.success) {
        return sendFailure(reply, {
          statusCode: 400,
          code: "INVALID_TRANSFER_REQUEST",
          message:
            "Send wallet, mode (deposit or withdraw), profileIndex (0 to 5) and a positive whole amountBaseUnits.",
        });
      }
      const session = readSession(request.headers.authorization, body.data.wallet);
      if (isFailureReply(session)) {
        return sendFailure(reply, session);
      }
      try {
        const built: BuildTransferResponse = await funds.buildTransfer(session, {
          mode: body.data.mode,
          profileIndex: body.data.profileIndex,
          amountBaseUnits: body.data.amountBaseUnits,
        });
        request.log.info(
          { operation: "build", mode: body.data.mode, profileIndex: body.data.profileIndex },
          "transfer built",
        );
        void reply.headers(NO_STORE_HEADERS);
        return built;
      } catch (error: unknown) {
        return handleFundsError(error, reply, request.log, "build");
      }
    },
  );

  app.post(
    "/v1/funds/transfers/submit",
    { bodyLimit: FUNDS_BODY_LIMIT_BYTES, config: transferRateLimit },
    async (request, reply) => {
      const body = submitBodySchema.safeParse(request.body);
      if (!body.success) {
        return sendFailure(reply, {
          statusCode: 400,
          code: "INVALID_SUBMIT_REQUEST",
          message: "Send wallet and the signed transaction as base64.",
        });
      }
      const session = readSession(request.headers.authorization, body.data.wallet);
      if (isFailureReply(session)) {
        return sendFailure(reply, session);
      }
      try {
        const submitted: SubmitTransferResponse = await funds.submitTransfer(
          session.wallet,
          body.data.transaction,
        );
        request.log.info(
          { operation: "submit", outcome: submitted.outcome, signature: submitted.signature },
          "transfer submitted",
        );
        // 202 when the RPC's answer was lost: the browser follows the signature instead of resending.
        void reply
          .code(submitted.outcome === "outcome_unknown" ? 202 : 200)
          .headers(NO_STORE_HEADERS);
        return submitted;
      } catch (error: unknown) {
        return handleFundsError(error, reply, request.log, "submit");
      }
    },
  );

  app.get<{ Params: { signature: string } }>(
    "/v1/funds/transfers/:signature",
    async (request, reply) => {
      const query = statusQuerySchema.safeParse(request.query);
      const signature = base58SignatureSchema.safeParse(request.params.signature);
      if (!query.success || !signature.success) {
        return sendFailure(reply, {
          statusCode: 400,
          code: "INVALID_STATUS_REQUEST",
          message: "Send a transaction signature in the path and the wallet as a query parameter.",
        });
      }
      const session = readSession(request.headers.authorization, query.data.wallet);
      if (isFailureReply(session)) {
        return sendFailure(reply, session);
      }
      try {
        const status: TransferStatusResponse = await funds.readTransferStatus(
          session.wallet,
          signature.data,
        );
        void reply.headers(NO_STORE_HEADERS);
        return status;
      } catch (error: unknown) {
        return handleFundsError(error, reply, request.log, "status");
      }
    },
  );

  done();
};
