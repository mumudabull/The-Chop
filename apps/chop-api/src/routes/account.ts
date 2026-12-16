// File: apps/chop-api/src/routes/account.ts
// Purpose: signed account reads for the web app: GET /v1/account/balances (T4) forwards the user's JWT to
// Imperial's GET /mobile/balances and returns each profile's idle USDC, and GET /v1/account/points forwards it to
// Imperial's GET /mobile/points and returns the wallet's Imperial Points for the active season (Rewards screen).
// chop-api forwards the JWT for one call and keeps nothing. A 401 here tells the web app the session is over, which
// opens the re-sign sheet. Both routes share one preamble (Bearer token, wallet check) and one failure mapping.

import { isImperialApiError } from "@the-chop/imperial-client";
import type { FastifyBaseLogger, FastifyPluginCallback, FastifyReply } from "fastify";
import type { ErrorResponse } from "../server.js";
import { readBearerToken } from "../auth/bearer-token.js";
import {
  IMPERIAL_UNAVAILABLE_REPLY,
  replyForTransportFailure,
  type FailureReply,
} from "../auth/imperial-failure-reply.js";
import type { ImperialSessionGateway } from "../auth/imperial-session-gateway.js";
import { decodeWalletPublicKey } from "../auth/sign-in-message.js";

export interface AccountRoutesOptions {
  readonly gateway: ImperialSessionGateway;
}

/** One Imperial profile's idle USDC in 6-decimal base units (1_000_000 = 1 USDC). */
export interface ProfileBalanceView {
  readonly profileIndex: number;
  readonly usdcBaseUnits: number;
}

/** GET /v1/account/balances */
export interface BalancesResponse {
  readonly wallet: string;
  /** One entry per profile (0 to 5), in Imperial's order. */
  readonly profiles: readonly ProfileBalanceView[];
  /** Sum over all profiles. Collateral in open positions or margin accounts is not included (Imperial spec). */
  readonly totalIdleUsdcBaseUnits: number;
}

/** GET /v1/account/points */
export interface PointsResponse {
  readonly wallet: string;
  /** Imperial's name for the active points season, or null when no season is live (both figures are then 0). */
  readonly seasonName: string | null;
  /** Whole points, floored, as Imperial's own site shows them. */
  readonly seasonPoints: number;
  /** The same figure in micro-points (6 decimals). */
  readonly seasonPointsMicros: number;
}

const NO_STORE_HEADERS = { "cache-control": "no-store", pragma: "no-cache" } as const;

function sendFailure(reply: FastifyReply, failure: FailureReply): FastifyReply {
  if (failure.retryAfterSeconds !== undefined) {
    void reply.header("retry-after", String(failure.retryAfterSeconds));
  }
  const body: ErrorResponse = { error: { code: failure.code, message: failure.message } };
  return reply.code(failure.statusCode).headers(NO_STORE_HEADERS).send(body);
}

const SESSION_INVALID_REPLY: FailureReply = {
  statusCode: 401,
  code: "SESSION_INVALID",
  message: "Your session is no longer valid. Sign the message again to continue.",
};

/** The signed session a route forwards upstream, once the Bearer token and the wallet have been checked. */
interface SignedAccountRequest {
  readonly jwt: string;
  readonly wallet: string;
}

const ACCOUNT_QUERY_SCHEMA = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: { wallet: { type: "string", maxLength: 64 } },
  },
} as const;

/**
 * Checks the Bearer token and the wallet query. Returns the signed request, or the failure to send without calling
 * Imperial at all.
 */
function readSignedAccountRequest(
  authorizationHeader: string | undefined,
  walletQuery: string | undefined,
): SignedAccountRequest | FailureReply {
  const jwt = readBearerToken(authorizationHeader);
  if (jwt === null) {
    return {
      statusCode: 401,
      code: "MISSING_SESSION",
      message: "Send the session as an Authorization Bearer token.",
    };
  }
  const wallet = walletQuery ?? "";
  if (decodeWalletPublicKey(wallet) === null) {
    return {
      statusCode: 400,
      code: "INVALID_WALLET",
      message: "The wallet address is not a Solana public key.",
    };
  }
  return { jwt, wallet };
}

function isFailureReply(value: SignedAccountRequest | FailureReply): value is FailureReply {
  return "statusCode" in value;
}

/**
 * Maps an error thrown by an Imperial read to the reply to send. A 401 from Imperial ends the session; transport
 * and upstream failures keep their own status (for example 429 with Retry-After). Anything that is not an Imperial
 * error is rethrown so Fastify answers 500 and logs it.
 */
function failureForImperialError(
  error: unknown,
  logger: FastifyBaseLogger,
  readName: string,
): FailureReply {
  if (!isImperialApiError(error)) {
    throw error;
  }
  const { failure } = error;
  if (failure.kind === "unauthorized") {
    return SESSION_INVALID_REPLY;
  }
  logger.info({ kind: failure.kind, detail: failure.message }, `${readName} read failed`);
  return replyForTransportFailure(failure) ?? IMPERIAL_UNAVAILABLE_REPLY;
}

/**
 * The JWT's wallet claim decides whose account Imperial reads; a different wallet means the browser paired the
 * session with the wrong address, so it must sign in again.
 */
const SESSION_WALLET_MISMATCH_REPLY: FailureReply = {
  statusCode: 401,
  code: "SESSION_WALLET_MISMATCH",
  message: "This session belongs to a different wallet. Sign in again.",
};

export const accountRoutes: FastifyPluginCallback<AccountRoutesOptions> = (app, options, done) => {
  const { gateway } = options;

  app.get<{ Querystring: { wallet?: string } }>(
    "/v1/account/balances",
    { schema: ACCOUNT_QUERY_SCHEMA },
    async (request, reply) => {
      const signed = readSignedAccountRequest(request.headers.authorization, request.query.wallet);
      if (isFailureReply(signed)) {
        return sendFailure(reply, signed);
      }

      let balances;
      try {
        balances = await gateway.readBalances(signed);
      } catch (error: unknown) {
        return sendFailure(reply, failureForImperialError(error, request.log, "balances"));
      }
      if (balances.wallet !== signed.wallet) {
        return sendFailure(reply, SESSION_WALLET_MISMATCH_REPLY);
      }

      const profiles = balances.profiles.map((profile): ProfileBalanceView => ({
        profileIndex: profile.profileIndex,
        usdcBaseUnits: profile.usdc,
      }));
      void reply.headers(NO_STORE_HEADERS);
      const body: BalancesResponse = {
        wallet: balances.wallet,
        profiles,
        totalIdleUsdcBaseUnits: profiles.reduce((sum, profile) => sum + profile.usdcBaseUnits, 0),
      };
      return body;
    },
  );

  app.get<{ Querystring: { wallet?: string } }>(
    "/v1/account/points",
    { schema: ACCOUNT_QUERY_SCHEMA },
    async (request, reply) => {
      const signed = readSignedAccountRequest(request.headers.authorization, request.query.wallet);
      if (isFailureReply(signed)) {
        return sendFailure(reply, signed);
      }

      let points;
      try {
        points = await gateway.readPoints(signed);
      } catch (error: unknown) {
        return sendFailure(reply, failureForImperialError(error, request.log, "points"));
      }
      if (points.wallet !== signed.wallet) {
        return sendFailure(reply, SESSION_WALLET_MISMATCH_REPLY);
      }

      void reply.headers(NO_STORE_HEADERS);
      const body: PointsResponse = {
        wallet: points.wallet,
        seasonName: points.seasonName,
        seasonPoints: points.seasonPoints,
        seasonPointsMicros: points.seasonPointsMicros,
      };
      return body;
    },
  );

  done();
};
