// File: apps/chop-api/src/auth/sign-in-message.test.ts
// Purpose: unit tests for the pre-Imperial sign-in checks: wallet and signature encoding, the exact message
// format, nonce freshness in seconds and milliseconds, and real ed25519 verification with throwaway keypairs.

import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { createTestWallet } from "../test-support/test-wallet.js";
import {
  NONCE_LIFETIME_MILLISECONDS,
  buildSignInMessage,
  checkSignInRequest,
  decodeWalletPublicKey,
  nonceToMilliseconds,
} from "./sign-in-message.js";

const NOW = Date.parse("2026-12-13T14:00:00.000Z");

function signedRequest(nonce = String(NOW)) {
  const wallet = createTestWallet();
  const message = buildSignInMessage(wallet.address, nonce);
  return {
    wallet,
    request: { wallet: wallet.address, message, signature: wallet.signText(message) },
  };
}

describe("checkSignInRequest", () => {
  it("accepts a correctly signed, fresh message", () => {
    const { request } = signedRequest();
    expect(checkSignInRequest(request, NOW)).toEqual({ ok: true, nonceIssuedAtMilliseconds: NOW });
  });

  it("reads a 10-digit nonce as seconds", () => {
    const { request } = signedRequest(String(Math.floor(NOW / 1000)));
    expect(checkSignInRequest(request, NOW)).toEqual({ ok: true, nonceIssuedAtMilliseconds: NOW });
    expect(nonceToMilliseconds("1765634400")).toBe(1_765_634_400_000);
    expect(nonceToMilliseconds("1765634400123")).toBe(1_765_634_400_123);
  });

  it("refuses a nonce near or past Imperial's 5-minute limit", () => {
    const { request } = signedRequest(String(NOW - NONCE_LIFETIME_MILLISECONDS + 10_000));
    expect(checkSignInRequest(request, NOW)).toEqual({ ok: false, reason: "nonce_expired" });
  });

  it("refuses a nonce from the future", () => {
    const { request } = signedRequest(String(NOW + 60_000));
    expect(checkSignInRequest(request, NOW)).toEqual({ ok: false, reason: "nonce_in_future" });
  });

  it.each([
    ["a random nonce", "abc123"],
    ["a nonce longer than 13 digits", "17656344001234"],
    ["an empty nonce", ""],
  ])("refuses %s", (_description, nonce) => {
    const { request } = signedRequest(nonce);
    expect(checkSignInRequest(request, NOW)).toEqual({ ok: false, reason: "message_mismatch" });
  });

  it("refuses a message for a different wallet", () => {
    const { request } = signedRequest();
    const other = createTestWallet();
    const message = buildSignInMessage(other.address, String(NOW));
    expect(
      checkSignInRequest({ ...request, message, signature: other.signText(message) }, NOW),
    ).toEqual({ ok: false, reason: "message_mismatch" });
  });

  it("refuses the delegate-mode message, which T4 does not support", () => {
    const { wallet, request } = signedRequest();
    const message = `imperial:delegate-connect:${wallet.address}:${wallet.address}:${String(NOW)}`;
    expect(
      checkSignInRequest({ ...request, message, signature: wallet.signText(message) }, NOW),
    ).toEqual({ ok: false, reason: "message_mismatch" });
  });

  it("refuses a signature made by another key", () => {
    const { request } = signedRequest();
    const impostor = createTestWallet();
    expect(
      checkSignInRequest({ ...request, signature: impostor.signText(request.message) }, NOW),
    ).toEqual({ ok: false, reason: "signature_mismatch" });
  });

  it("refuses a signature over different text", () => {
    const { wallet, request } = signedRequest();
    expect(
      checkSignInRequest({ ...request, signature: wallet.signText(`${request.message}0`) }, NOW),
    ).toEqual({ ok: false, reason: "signature_mismatch" });
  });

  it.each([
    ["not base58", "0OIl"],
    ["the wrong length", bs58.encode(new Uint8Array(32))],
  ])("refuses a signature that is %s", (_description, signature) => {
    const { request } = signedRequest();
    expect(checkSignInRequest({ ...request, signature }, NOW)).toEqual({
      ok: false,
      reason: "invalid_signature_encoding",
    });
  });

  it("refuses a wallet that is not a 32-byte base58 key", () => {
    const { request } = signedRequest();
    expect(checkSignInRequest({ ...request, wallet: "not-a-wallet" }, NOW)).toEqual({
      ok: false,
      reason: "invalid_wallet",
    });
  });
});

describe("decodeWalletPublicKey", () => {
  it("accepts a canonical address and refuses other spellings of the same bytes", () => {
    const wallet = createTestWallet();
    expect(decodeWalletPublicKey(wallet.address)?.length).toBe(32);
    expect(decodeWalletPublicKey(`1${wallet.address}`)).toBeNull();
    expect(decodeWalletPublicKey(bs58.encode(new Uint8Array(31).fill(7)))).toBeNull();
  });
});
