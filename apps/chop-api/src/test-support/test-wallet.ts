// File: apps/chop-api/src/test-support/test-wallet.ts
// Purpose: a throwaway ed25519 keypair standing in for a user's Solana wallet (or Imperial's fee sponsor) in
// chop-api's sign-in and deposit tests. It is generated fresh in memory for each test, holds no funds, and is
// never written anywhere. Test-only.

import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import bs58 from "bs58";

export interface TestWallet {
  /** Base58 public key, as a Solana wallet address. */
  readonly address: string;
  /** Signs UTF-8 text and returns the base58 signature, as a wallet's signMessage would. */
  signText(text: string): string;
  /** Signs raw bytes (a transaction message) and returns the 64-byte ed25519 signature. */
  signBytes(bytes: Uint8Array): Uint8Array;
}

/** The 32 raw key bytes sit at the end of an ed25519 SPKI DER encoding. */
function rawPublicKey(publicKey: KeyObject): Uint8Array {
  return publicKey.export({ format: "der", type: "spki" }).subarray(-32);
}

export function createTestWallet(): TestWallet {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    address: bs58.encode(rawPublicKey(publicKey)),
    signText: (text) => bs58.encode(sign(null, Buffer.from(text, "utf8"), privateKey)),
    signBytes: (bytes) => new Uint8Array(sign(null, bytes, privateKey)),
  };
}
