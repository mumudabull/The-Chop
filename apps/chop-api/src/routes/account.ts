// File: apps/chop-api/src/routes/account.ts
// Purpose: signed account reads for the web app (T4): GET /v1/account/balances forwards the user's JWT to
// Imperial's GET /mobile/balances and returns each profile's idle USDC. chop-api forwards the JWT for this one call
// and keeps nothing. A 401 here tells the web app the session is over, which opens the re-sign sheet.

import { isImperialApiError, type ValidatedMobileBalances } from "@the-chop/imperial-client";
import type { FastifyPluginCallback, FastifyReply } from "fastify";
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

export const accountRoutes: FastifyPluginCallback<AccountRoutesOptions> = (app, options, done) => {
  const { gateway } = options;

  app.get<{ Querystring: { wallet?: string } }>(
    "/v1/account/balances",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { wallet: { type: "string", maxLength: 64 } },
        },
      },
    },
    async (request, reply) => {
      const jwt = readBearerToken(request.headers.authorization);
      if (jwt === null) {
        return sendFailure(reply, {
          statusCode: 401,
          code: "MISSING_SESSION",
          message: "Send the session as an Authorization Bearer token.",
        });
      }
      const wallet = request.query.wallet ?? "";
      if (decodeWalletPublicKey(wallet) === null) {
        return sendFailure(reply, {
          statusCode: 400,
          code: "INVALID_WALLET",
          message: "The wallet address is not a Solana public key.",
        });
      }

      let balances: ValidatedMobileBalances;
      try {
        balances = await gateway.readBalances({ jwt, wallet });
      } catch (error: unknown) {
        if (!isImperialApiError(error)) {
          throw error;
        }
        const { failure } = error;
        if (failure.kind === "unauthorized") {
          return sendFailure(reply, SESSION_INVALID_REPLY);
        }
        request.log.info({ kind: failure.kind, detail: failure.message }, "balances read failed");
        return sendFailure(reply, replyForTransportFailure(failure) ?? IMPERIAL_UNAVAILABLE_REPLY);
      }

      // The JWT's wallet claim decides whose balances Imperial returns; a different wallet means the browser paired
      // the session with the wrong address, so it must sign in again.
      if (balances.wallet !== wallet) {
        return sendFailure(reply, {
          statusCode: 401,
          code: "SESSION_WALLET_MISMATCH",
          message: "This session belongs to a different wallet. Sign in again.",
        });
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

  done();
};
