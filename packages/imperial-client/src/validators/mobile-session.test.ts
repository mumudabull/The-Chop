// File: packages/imperial-client/src/validators/mobile-session.test.ts
// Purpose: checks the sign-in and balance validators against a recorded real Imperial balances answer, the
// response shapes seen live on 2026-12-13, and malformed input. Also proves a failed exchange validation never
// echoes the JWT it was given.

import { describe, expect, it } from "vitest";
import recordedBalances from "../test-support/recorded-mobile-balances.json" with { type: "json" };
import {
  mobileBalancesResponseSchema,
  mobileConnectResponseSchema,
  mobileExchangeResponseSchema,
  revokeResponseSchema,
} from "./mobile-session.js";

/** A JWT-shaped string made up for tests; not issued by Imperial. */
const SYNTHETIC_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJ3YWxsZXQiOiJ0ZXN0In0.c2lnbmF0dXJlLW5vdC1yZWFs";

describe("mobile sign-in validators", () => {
  it("accepts the connect and exchange shapes Imperial answered live", () => {
    expect(mobileConnectResponseSchema.parse({ code: "a1b2c3" })).toEqual({ code: "a1b2c3" });
    expect(
      mobileExchangeResponseSchema.parse({ jwt: SYNTHETIC_JWT, expiresAt: 1_768_403_200 }),
    ).toEqual({ jwt: SYNTHETIC_JWT, expiresAt: 1_768_403_200 });
  });

  it.each([
    ["the prose spelling expires_at", { jwt: SYNTHETIC_JWT, expires_at: 1_768_403_200 }],
    ["a non-JWT token", { jwt: "not a token", expiresAt: 1 }],
    ["a fractional expiry", { jwt: SYNTHETIC_JWT, expiresAt: 1.5 }],
    ["a missing jwt", { expiresAt: 1 }],
  ])("rejects an exchange answer with %s", (_description, input) => {
    expect(mobileExchangeResponseSchema.safeParse(input).success).toBe(false);
  });

  it("never repeats the JWT in a validation error", () => {
    const result = mobileExchangeResponseSchema.safeParse({
      jwt: SYNTHETIC_JWT,
      expiresAt: "soon",
    });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error)).not.toContain(SYNTHETIC_JWT);
    expect(String(result.error)).not.toContain(SYNTHETIC_JWT);
  });

  it("rejects an empty connect code and a revoke answer that is not a success", () => {
    expect(mobileConnectResponseSchema.safeParse({ code: "" }).success).toBe(false);
    expect(revokeResponseSchema.safeParse({ success: false }).success).toBe(false);
    expect(revokeResponseSchema.parse({ success: true })).toEqual({ success: true });
  });
});

describe("mobileBalancesResponseSchema", () => {
  it("accepts a recorded Imperial answer for an unfunded wallet", () => {
    const balances = mobileBalancesResponseSchema.parse(recordedBalances.body);
    expect(balances.wallet).toBe("J1B5P6LeXPDLpsTKY8w7TXFW7zPN7r5MQzBePMNofD6A");
    expect(balances.profiles.map((profile) => profile.profileIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(balances.profiles.every((profile) => profile.usdc === 0)).toBe(true);
  });

  it.each([
    [
      "a profile index above 5",
      { wallet: "J1B5", profiles: [{ profileIndex: 6, profilePda: "A", usdc: 0 }] },
    ],
    [
      "a negative balance",
      { wallet: "J1B5", profiles: [{ profileIndex: 0, profilePda: "A", usdc: -1 }] },
    ],
    [
      "a string balance",
      { wallet: "J1B5", profiles: [{ profileIndex: 0, profilePda: "A", usdc: "0" }] },
    ],
    ["a wallet outside base58", { wallet: "0OIl", profiles: [] }],
  ])("rejects %s", (_description, input) => {
    expect(mobileBalancesResponseSchema.safeParse(input).success).toBe(false);
  });
});
