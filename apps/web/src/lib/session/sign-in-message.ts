// File: apps/web/src/lib/session/sign-in-message.ts
// Purpose: builds the exact plain-text message a wallet signs to sign in to Imperial, and fetches the nonce for it
// from chop-api's clock (so a wrong clock on the user's device cannot make the message invalid). Format, from
// Imperial's spec (MobileConnectRequest.message): `imperial:mobile-connect:{wallet}:{nonce}`, where nonce is a Unix
// timestamp, single use, valid for 5 minutes. chop-api checks the same format before calling Imperial.

import { z } from "zod";
import { requestChopApi, type ChopApiResult } from "../chop-api/chop-api-request";

export const SIGN_IN_MESSAGE_PREFIX = "imperial:mobile-connect:";

const nonceResponseSchema = z.object({
  nonce: z.string().regex(/^[0-9]{1,13}$/),
  messagePrefix: z.literal(SIGN_IN_MESSAGE_PREFIX),
  validForSeconds: z.number().int().positive(),
});

export interface PreparedSignInMessage {
  readonly wallet: string;
  /** The exact text shown to the user and passed to the wallet. */
  readonly text: string;
  /** Local time (Unix ms) when this message should be replaced by a fresh one, before Imperial would refuse it. */
  readonly refreshAtMilliseconds: number;
}

/** chop-api refuses a nonce in the last 20 s of its 5 minutes; the preview refreshes a minute before that. */
const REFRESH_BEFORE_EXPIRY_MILLISECONDS = 80_000;

export function buildSignInMessage(wallet: string, nonce: string): string {
  return `${SIGN_IN_MESSAGE_PREFIX}${wallet}:${nonce}`;
}

/** Asks chop-api for a nonce and returns the message the wallet must sign. */
export async function prepareSignInMessage(
  wallet: string,
  signal?: AbortSignal,
): Promise<ChopApiResult<PreparedSignInMessage>> {
  const result = await requestChopApi({
    path: "/v1/auth/nonce",
    responseSchema: nonceResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  if (!result.ok) {
    return result;
  }
  return {
    ok: true,
    data: {
      wallet,
      text: buildSignInMessage(wallet, result.data.nonce),
      // Measured on the local clock from now, so clock skew between device and server does not matter.
      refreshAtMilliseconds:
        Date.now() + result.data.validForSeconds * 1000 - REFRESH_BEFORE_EXPIRY_MILLISECONDS,
    },
  };
}
