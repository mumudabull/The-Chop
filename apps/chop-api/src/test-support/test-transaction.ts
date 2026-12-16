// File: apps/chop-api/src/test-support/test-transaction.ts
// Purpose: builds real Solana wire-format transactions for chop-api's deposit and withdraw tests (T5), shaped like
// the ones Imperial's POST /deposit/build-tx returns: a legacy or version 0 message with a fee sponsor and the user's
// wallet as required signers, some read-only accounts, instructions and (for version 0) an address table lookup,
// signed by throwaway ed25519 keys. Test-only; no key here holds funds and nothing is sent to any network.

import { randomBytes } from "node:crypto";
import bs58 from "bs58";
import type { TestWallet } from "./test-wallet.js";

/** Solana's compact-u16 length prefix. */
export function encodeCompactU16(value: number): Uint8Array {
  const bytes: number[] = [];
  let remaining = value;
  for (;;) {
    const sevenBits = remaining & 0x7f;
    remaining >>= 7;
    if (remaining === 0) {
      bytes.push(sevenBits);
      return new Uint8Array(bytes);
    }
    bytes.push(sevenBits | 0x80);
  }
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

export interface TestTransactionOptions {
  readonly version: "legacy" | 0;
  /** Required signers in slot order; the first pays the fee. */
  readonly signers: readonly TestWallet[];
  /** Extra non-signer accounts (token accounts, programs). */
  readonly otherAccountCount?: number;
  readonly instructionDataBytes?: number;
}

export interface TestTransaction {
  readonly messageBytes: Uint8Array;
  readonly recentBlockhash: string;
  /** Serializes with these signatures (null leaves the slot empty, as an unsigned slot is sent). */
  serialize(signatures: readonly (Uint8Array | null)[]): Uint8Array;
  /** The signature `signer` makes over the message. */
  signatureBy(signer: TestWallet): Uint8Array;
}

export function buildTestTransaction(options: TestTransactionOptions): TestTransaction {
  const otherAccountCount = options.otherAccountCount ?? 4;
  const signerKeys = options.signers.map((signer) => bs58.decode(signer.address));
  const otherKeys = Array.from(
    { length: otherAccountCount },
    () => new Uint8Array(randomBytes(32)),
  );
  const accountKeys = [...signerKeys, ...otherKeys];
  const blockhash = new Uint8Array(randomBytes(32));

  const instruction = concatenate([
    new Uint8Array([accountKeys.length - 1]), // program id index: the last account
    encodeCompactU16(2),
    new Uint8Array([0, 1]),
    encodeCompactU16(options.instructionDataBytes ?? 9),
    new Uint8Array(randomBytes(options.instructionDataBytes ?? 9)),
  ]);

  const header = new Uint8Array([signerKeys.length, 0, 1]);
  const body = concatenate([
    header,
    encodeCompactU16(accountKeys.length),
    ...accountKeys,
    blockhash,
    encodeCompactU16(1),
    instruction,
  ]);
  const messageBytes =
    options.version === 0
      ? concatenate([
          new Uint8Array([0x80]),
          body,
          // One address table lookup with one writable and one read-only index.
          encodeCompactU16(1),
          new Uint8Array(randomBytes(32)),
          encodeCompactU16(1),
          new Uint8Array([3]),
          encodeCompactU16(1),
          new Uint8Array([7]),
        ])
      : body;

  return {
    messageBytes,
    recentBlockhash: bs58.encode(blockhash),
    serialize: (signatures) =>
      concatenate([
        encodeCompactU16(signatures.length),
        ...signatures.map((signature) => signature ?? new Uint8Array(64)),
        messageBytes,
      ]),
    signatureBy: (signer) => signer.signBytes(messageBytes),
  };
}

/**
 * What Imperial's build-tx returns for a sponsored transfer: the sponsor (fee payer) has signed slot 0, the wallet's
 * slot 1 is empty. Returns the base64 text and the parts a test needs to sign and inspect it.
 */
export function buildSponsoredTransfer(
  sponsor: TestWallet,
  wallet: TestWallet,
  version: "legacy" | 0 = 0,
): { readonly base64: string; readonly transaction: TestTransaction; signedByWallet(): string } {
  const transaction = buildTestTransaction({ version, signers: [sponsor, wallet] });
  const sponsorSignature = transaction.signatureBy(sponsor);
  return {
    base64: Buffer.from(transaction.serialize([sponsorSignature, null])).toString("base64"),
    transaction,
    signedByWallet: () =>
      Buffer.from(
        transaction.serialize([sponsorSignature, transaction.signatureBy(wallet)]),
      ).toString("base64"),
  };
}
