// File: apps/chop-api/src/auth/sign-in-message.ts
// Purpose: checks a wallet sign-in request before chop-api spends Imperial's request budget on it: the wallet is
// a 32-byte Solana public key, the message is exactly Imperial's `imperial:mobile-connect:{wallet}:{nonce}`, the
// nonce is a fresh Unix timestamp, and the ed25519 signature verifies against the wallet. Imperial answers every
// failed signature, stale nonce and replay with the same opaque 401, so checking here first gives the user a
// specific reason. Imperial still verifies everything itself; these checks only fail early.

import { createPublicKey, verify, type KeyObject } from "node:crypto";
import bs58 from "bs58";

/** Wallet-mode prefix from the spec's MobileConnectRequest.message description. */
export const SIGN_IN_MESSAGE_PREFIX = "imperial:mobile-connect:";

/**
 * Imperial rejects a nonce more than 5 minutes old or more than 5 minutes in the future (MobileConnectRequest).
 * chop-api issues the nonce from its own clock (GET /v1/auth/nonce), so the browser's clock does not matter.
 */
export const NONCE_LIFETIME_MILLISECONDS = 5 * 60 * 1000;

/**
 * Accepted ahead of chop-api's clock. Small, because chop-api issued the nonce itself; it only absorbs rounding
 * between a seconds nonce and this clock.
 */
const NONCE_FUTURE_TOLERANCE_MILLISECONDS = 5_000;

/**
 * chop-api refuses a nonce this close to Imperial's 5-minute limit, so it cannot expire between this check and
 * Imperial's (two network hops, each with a 10 s client timeout).
 */
const NONCE_SAFETY_MARGIN_MILLISECONDS = 20_000;

/** Imperial: "digits only, at most 13 of them" (a Unix time in seconds or milliseconds). */
const NONCE_PATTERN = /^[0-9]{1,13}$/;

/** Below this a nonce is read as seconds, at or above it as milliseconds (10^11 s is the year 5138). */
const SECONDS_NONCE_CEILING = 100_000_000_000;

const ED25519_PUBLIC_KEY_BYTES = 32;
const ED25519_SIGNATURE_BYTES = 64;

/** DER prefix of an SPKI-wrapped ed25519 public key (RFC 8410); the 32 raw key bytes follow it. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export type SignInCheckFailure =
  | { readonly reason: "invalid_wallet" }
  | { readonly reason: "invalid_signature_encoding" }
  | { readonly reason: "message_mismatch" }
  | { readonly reason: "nonce_expired" }
  | { readonly reason: "nonce_in_future" }
  | { readonly reason: "signature_mismatch" };

export type SignInCheckResult =
  | { readonly ok: true; readonly nonceIssuedAtMilliseconds: number }
  | ({ readonly ok: false } & SignInCheckFailure);

export interface SignInRequestFields {
  readonly wallet: string;
  readonly message: string;
  readonly signature: string;
}

/** Builds the exact text the wallet signs. The web app builds the same string; this is the reference. */
export function buildSignInMessage(wallet: string, nonce: string): string {
  return `${SIGN_IN_MESSAGE_PREFIX}${wallet}:${nonce}`;
}

/** Decodes base58 text, or returns null for anything outside the alphabet. */
function decodeBase58(text: string): Uint8Array | null {
  try {
    return bs58.decode(text);
  } catch {
    return null;
  }
}

/** The wallet's raw public key, or null unless it is canonical base58 of exactly 32 bytes. */
export function decodeWalletPublicKey(wallet: string): Uint8Array | null {
  const bytes = decodeBase58(wallet);
  // Re-encoding rejects non-canonical spellings (extra leading "1"s), so one key has one accepted spelling.
  if (bytes?.length !== ED25519_PUBLIC_KEY_BYTES || bs58.encode(bytes) !== wallet) {
    return null;
  }
  return bytes;
}

function toPublicKeyObject(rawPublicKey: Uint8Array): KeyObject {
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, rawPublicKey]),
    format: "der",
    type: "spki",
  });
}

/** Converts a nonce to milliseconds since the epoch, reading short values as seconds. */
export function nonceToMilliseconds(nonce: string): number {
  const value = Number(nonce);
  return value < SECONDS_NONCE_CEILING ? value * 1000 : value;
}

/** Checks one sign-in request against `now` (milliseconds). Pure apart from the signature verification. */
export function checkSignInRequest(fields: SignInRequestFields, now: number): SignInCheckResult {
  const publicKey = decodeWalletPublicKey(fields.wallet);
  if (publicKey === null) {
    return { ok: false, reason: "invalid_wallet" };
  }

  const expectedPrefix = `${SIGN_IN_MESSAGE_PREFIX}${fields.wallet}:`;
  const nonce = fields.message.startsWith(expectedPrefix)
    ? fields.message.slice(expectedPrefix.length)
    : null;
  if (nonce === null || !NONCE_PATTERN.test(nonce)) {
    return { ok: false, reason: "message_mismatch" };
  }

  const issuedAt = nonceToMilliseconds(nonce);
  if (issuedAt > now + NONCE_FUTURE_TOLERANCE_MILLISECONDS) {
    return { ok: false, reason: "nonce_in_future" };
  }
  if (now - issuedAt > NONCE_LIFETIME_MILLISECONDS - NONCE_SAFETY_MARGIN_MILLISECONDS) {
    return { ok: false, reason: "nonce_expired" };
  }

  const signature = decodeBase58(fields.signature);
  if (signature?.length !== ED25519_SIGNATURE_BYTES) {
    return { ok: false, reason: "invalid_signature_encoding" };
  }

  // ed25519 signs the message bytes directly (no prehash), so the digest algorithm argument is null.
  const isValid = verify(
    null,
    Buffer.from(fields.message, "utf8"),
    toPublicKeyObject(publicKey),
    signature,
  );
  return isValid
    ? { ok: true, nonceIssuedAtMilliseconds: issuedAt }
    : { ok: false, reason: "signature_mismatch" };
}
