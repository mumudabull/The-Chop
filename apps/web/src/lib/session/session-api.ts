// File: apps/web/src/lib/session/session-api.ts
// Purpose: the browser side of chop-api's session routes: send a signed sign-in message and get the session back,
// revoke a session on sign-out, read the signed-in wallet's idle USDC, and read its Imperial Points for the active
// season (Rewards screen and the desktop points pill). A 401 on a signed read marks the
// session rejected in the memory store, which opens the re-sign sheet. Responses are validated before use.

import { z } from "zod";
import {
  requestChopApi,
  type ChopApiFailure,
  type ChopApiResult,
} from "../chop-api/chop-api-request";
import { sessionStore, type SessionAuthorization } from "./session-store";

const signInResponseSchema = z.object({
  session: z.object({
    wallet: z.string().min(32).max(44),
    jwt: z.string().min(1),
    expiresAt: z.number().int().positive(),
  }),
});

const signOutResponseSchema = z.object({
  status: z.enum(["revoked", "already_invalid"]),
});

const balancesResponseSchema = z.object({
  wallet: z.string(),
  profiles: z.array(
    z.object({
      profileIndex: z.number().int().min(0).max(5),
      usdcBaseUnits: z.number().int().nonnegative(),
    }),
  ),
  totalIdleUsdcBaseUnits: z.number().int().nonnegative(),
});

export type AccountBalances = z.infer<typeof balancesResponseSchema>;

/** chop-api GET /v1/account/points: Imperial's figures, passed through unchanged. */
const imperialPointsResponseSchema = z.object({
  wallet: z.string(),
  seasonName: z.string().nullable(),
  seasonPoints: z.number().int().nonnegative(),
  seasonPointsMicros: z.number().int().nonnegative(),
});

export type ImperialPoints = z.infer<typeof imperialPointsResponseSchema>;

export interface SignedSignInMessage {
  readonly wallet: string;
  readonly message: string;
  /** Base58 ed25519 signature over the UTF-8 bytes of `message`. */
  readonly signature: string;
}

/** HTTP 401 codes from chop-api that mean the session is over. */
const SESSION_ENDED_CODES: ReadonlySet<string> = new Set([
  "SESSION_INVALID",
  "SESSION_WALLET_MISMATCH",
  "MISSING_SESSION",
]);

/** True when a signed chop-api call failed because the session is over (the re-sign sheet should open). */
export function isSessionEndedFailure(failure: ChopApiFailure): boolean {
  return failure.status === 401 && SESSION_ENDED_CODES.has(failure.code);
}

/**
 * Marks the session rejected in the memory store when a signed call's failure means it is over, which opens the
 * re-sign sheet. Every signed read and write in the app goes through this after its request.
 */
export function noteSessionResult<Data>(result: ChopApiResult<Data>, wallet: string): void {
  if (!result.ok && isSessionEndedFailure(result.failure)) {
    sessionStore.markRejected(wallet);
  }
}

/**
 * Exchanges a signed message for a session and stores it in memory. On success the JWT goes straight into the
 * store; it is not returned to the caller, so no component ever holds it.
 */
export async function completeSignIn(
  signed: SignedSignInMessage,
): Promise<ChopApiResult<{ readonly wallet: string }>> {
  const result = await requestChopApi({
    method: "POST",
    path: "/v1/auth/sign-in",
    body: signed,
    responseSchema: signInResponseSchema,
  });
  if (!result.ok) {
    return result;
  }
  const { session } = result.data;
  if (session.wallet !== signed.wallet) {
    return {
      ok: false,
      failure: {
        kind: "invalid_response",
        status: 200,
        code: "SESSION_WALLET_MISMATCH",
        message: "The session returned was for a different wallet. Nothing was saved.",
        retryAfterSeconds: null,
      },
    };
  }
  sessionStore.establish({
    wallet: session.wallet,
    jwt: session.jwt,
    expiresAtSeconds: session.expiresAt,
  });
  return { ok: true, data: { wallet: session.wallet } };
}

/**
 * Revokes a session at Imperial. Called after the store has already forgotten it, so the user is signed out
 * locally even when this request fails. `keepalive` lets the request outlive the page (tab close or reload).
 */
export async function revokeSession(
  authorization: SessionAuthorization,
  options: { readonly keepalive?: boolean } = {},
): Promise<void> {
  await requestChopApi({
    method: "POST",
    path: "/v1/auth/sign-out",
    body: { wallet: authorization.wallet },
    bearerToken: authorization.jwt,
    responseSchema: signOutResponseSchema,
    ...(options.keepalive === true ? { keepalive: true } : {}),
  });
}

/** Reads idle USDC per profile for the signed-in wallet. Marks the session rejected on a session-ending 401. */
export async function readAccountBalances(
  signal?: AbortSignal,
): Promise<ChopApiResult<AccountBalances> | null> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return null;
  }
  const result = await requestChopApi({
    path: `/v1/account/balances?wallet=${encodeURIComponent(authorization.wallet)}`,
    bearerToken: authorization.jwt,
    responseSchema: balancesResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  noteSessionResult(result, authorization.wallet);
  return result;
}

/**
 * Reads the signed-in wallet's Imperial Points for the active season. Imperial credits points weekly, so callers
 * read once per sign-in or page visit rather than polling. Marks the session rejected on a session-ending 401.
 */
export async function readImperialPoints(
  signal?: AbortSignal,
): Promise<ChopApiResult<ImperialPoints> | null> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return null;
  }
  const result = await requestChopApi({
    path: `/v1/account/points?wallet=${encodeURIComponent(authorization.wallet)}`,
    bearerToken: authorization.jwt,
    responseSchema: imperialPointsResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  if (!result.ok && result.failure.status === 401 && SESSION_ENDED_CODES.has(result.failure.code)) {
    sessionStore.markRejected(authorization.wallet);
  }
  return result;
}
