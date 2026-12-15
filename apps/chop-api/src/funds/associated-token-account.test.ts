// File: apps/chop-api/src/funds/associated-token-account.test.ts
// Purpose: checks the associated token account derivation against addresses computed with Solana's reference
// libraries (@solana/spl-token getAssociatedTokenAddressSync, 2026-12-13), and the ed25519 on-curve test that
// program derived addresses rely on.

import { generateKeyPairSync } from "node:crypto";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { associatedTokenAddress, isOnEd25519Curve } from "./associated-token-account.js";
import { USDC_MAINNET_MINT } from "./solana-rpc.js";

describe("associatedTokenAddress", () => {
  it("matches the reference derivation for USDC", () => {
    // Vectors from @solana/spl-token getAssociatedTokenAddressSync(USDC mint, owner, allowOwnerOffCurve = true).
    expect(
      associatedTokenAddress("4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T", USDC_MAINNET_MINT),
    ).toBe("F8biqkCRK2tHR6EncrcXDGgVTkGRrtojqyW39w41Qspn");
    expect(associatedTokenAddress("11111111111111111111111111111111", USDC_MAINNET_MINT)).toBe(
      "HJt8Tjdsc9ms9i4WCZEzhzr4oyf3ANcdzXrNdLPFqm3M",
    );
  });

  it("always returns an address off the curve", () => {
    const address = associatedTokenAddress(
      "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T",
      USDC_MAINNET_MINT,
    );
    expect(isOnEd25519Curve(bs58.decode(address))).toBe(false);
  });
});

describe("isOnEd25519Curve", () => {
  it("accepts real ed25519 public keys", () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const publicKey = generateKeyPairSync("ed25519")
        .publicKey.export({ format: "der", type: "spki" })
        .subarray(-32);
      expect(isOnEd25519Curve(publicKey)).toBe(true);
    }
    // All zeros encodes y = 0, a valid point.
    expect(isOnEd25519Curve(new Uint8Array(32))).toBe(true);
  });

  it("rejects the reference off-curve address and wrong lengths", () => {
    expect(isOnEd25519Curve(bs58.decode("F8biqkCRK2tHR6EncrcXDGgVTkGRrtojqyW39w41Qspn"))).toBe(
      false,
    );
    expect(isOnEd25519Curve(new Uint8Array(31))).toBe(false);
  });
});
