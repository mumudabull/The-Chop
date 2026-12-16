// File: apps/chop-api/src/auth/imperial-session-gateway.ts
// Purpose: the only place chop-api calls Imperial's sign-in and account endpoints (T4): POST /mobile/connect then
// POST /mobile/exchange to turn a wallet signature into a JWT, POST /mobile/revoke to end a session, and
// GET /mobile/balances to read a wallet's idle USDC, and GET /mobile/points to read its Imperial Points for the
// active season. The JWT passes through: it is returned to the caller or used
// for one upstream call, and is never stored, cached or logged here.

import {
  ImperialApiError,
  mobileBalancesResponseSchema,
  mobileConnectResponseSchema,
  mobileExchangeResponseSchema,
  mobilePointsResponseSchema,
  revokeResponseSchema,
  type ImperialClient,
  type ImperialFailure,
  type ValidatedMobileBalances,
  type ValidatedMobilePoints,
} from "@the-chop/imperial-client";
import type { SignInRequestFields } from "./sign-in-message.js";

/** What a completed sign-in hands back to the browser. */
export interface IssuedSession {
  readonly wallet: string;
  readonly jwt: string;
  /** Unix seconds, from Imperial's `expiresAt`. A live sign-in on 2026-12-13 got 30 days. */
  readonly expiresAt: number;
}

/** Which Imperial step failed, so the route can phrase the error (a failed exchange means the code was lost). */
export type SignInStep = "connect" | "exchange";

/** A failure from one of Imperial's sign-in steps, carrying the client's mapped failure unchanged. */
export class SignInStepError extends Error {
  constructor(
    readonly step: SignInStep,
    readonly failure: ImperialFailure,
  ) {
    super(`Imperial ${step} failed: ${failure.message}`);
    this.name = "SignInStepError";
  }
}

/** The ImperialClient methods this gateway uses, so tests can drive it with the real client and a scripted fetch. */
export type ImperialSessionTransport = Pick<ImperialClient, "postValidated" | "getValidated">;

function unwrapFailure(error: unknown): ImperialFailure {
  if (error instanceof ImperialApiError) {
    return error.failure;
  }
  throw error;
}

export class ImperialSessionGateway {
  constructor(private readonly imperial: ImperialSessionTransport) {}

  /**
   * Runs Imperial's two-step sign-in. Neither POST is retried (the client never retries POSTs): the nonce and the
   * connect code are single-use, so a resend could only fail, and the user signs a fresh message instead.
   */
  async signIn(request: SignInRequestFields): Promise<IssuedSession> {
    let code: string;
    try {
      const connected = await this.imperial.postValidated(
        "/api/v1/mobile/connect",
        mobileConnectResponseSchema,
        {
          body: { wallet: request.wallet, message: request.message, signature: request.signature },
        },
      );
      code = connected.data.code;
    } catch (error: unknown) {
      throw new SignInStepError("connect", unwrapFailure(error));
    }

    try {
      const exchanged = await this.imperial.postValidated(
        "/api/v1/mobile/exchange",
        mobileExchangeResponseSchema,
        { body: { code } },
      );
      return {
        wallet: request.wallet,
        jwt: exchanged.data.jwt,
        expiresAt: exchanged.data.expiresAt,
      };
    } catch (error: unknown) {
      throw new SignInStepError("exchange", unwrapFailure(error));
    }
  }

  /**
   * Adds the JWT to Imperial's revocation list. A live check on 2026-12-13 showed the revocation taking effect
   * within a few seconds rather than instantly.
   */
  async revoke(authorization: { readonly jwt: string; readonly wallet: string }): Promise<void> {
    await this.imperial.postValidated("/api/v1/mobile/revoke", revokeResponseSchema, {
      authorization,
    });
  }

  /** The wallet's idle USDC per profile. Collateral in positions or margin accounts is not included (spec). */
  async readBalances(authorization: {
    readonly jwt: string;
    readonly wallet: string;
  }): Promise<ValidatedMobileBalances> {
    const response = await this.imperial.getValidated(
      "/api/v1/mobile/balances",
      mobileBalancesResponseSchema,
      { authorization },
    );
    return response.data;
  }

  /**
   * The wallet's Imperial Points for the active season. Imperial credits points in weekly batches, so this figure
   * changes at each weekly close rather than per trade.
   */
  async readPoints(authorization: {
    readonly jwt: string;
    readonly wallet: string;
  }): Promise<ValidatedMobilePoints> {
    const response = await this.imperial.getValidated(
      "/api/v1/mobile/points",
      mobilePointsResponseSchema,
      { authorization },
    );
    return response.data;
  }
}
