// File: apps/chop-api/src/funds/solana-transaction.test.ts
// Purpose: tests the Solana wire-format decoder and signature checks used by deposit and withdraw (T5) with real
// ed25519 keys: legacy and version 0 messages, signer order, blockhash, empty and forged signatures, the transaction
// id, strict base64, and every malformed shape the decoder must refuse (truncation, trailing bytes, slot count
// mismatches, unsupported versions, oversized and non-minimal length prefixes).

import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { buildTestTransaction, encodeCompactU16 } from "../test-support/test-transaction.js";
import { createTestWallet } from "../test-support/test-wallet.js";
import {
  MAXIMUM_TRANSACTION_BYTES,
  TransactionDecodeError,
  decodeBase64Strict,
  decodeTransaction,
  encodeBase64,
  isEmptySignature,
  isValidSignature,
  messageFingerprint,
  signerIndexOf,
  transactionSignature,
} from "./solana-transaction.js";

describe("decodeTransaction", () => {
  it.each(["legacy", 0] as const)(
    "reads a %s transaction's signers, blockhash and message",
    (version) => {
      const sponsor = createTestWallet();
      const wallet = createTestWallet();
      const built = buildTestTransaction({ version, signers: [sponsor, wallet] });
      const decoded = decodeTransaction(built.serialize([built.signatureBy(sponsor), null]));

      expect(decoded.version).toBe(version);
      expect(decoded.signerAddresses).toEqual([sponsor.address, wallet.address]);
      expect(decoded.recentBlockhash).toBe(built.recentBlockhash);
      expect(Buffer.from(decoded.messageBytes).equals(Buffer.from(built.messageBytes))).toBe(true);
      expect(signerIndexOf(decoded, wallet.address)).toBe(1);
      expect(signerIndexOf(decoded, createTestWallet().address)).toBe(-1);
      expect(isEmptySignature(decoded.signatures[1] ?? new Uint8Array(1))).toBe(true);
    },
  );

  it("verifies a real signature and refuses an empty, forged or misplaced one", () => {
    const sponsor = createTestWallet();
    const wallet = createTestWallet();
    const built = buildTestTransaction({ version: 0, signers: [sponsor, wallet] });
    const decoded = decodeTransaction(
      built.serialize([built.signatureBy(sponsor), built.signatureBy(wallet)]),
    );
    const [sponsorSignature, walletSignature] = decoded.signatures;
    if (sponsorSignature === undefined || walletSignature === undefined) {
      throw new Error("expected two signatures");
    }

    expect(isValidSignature(decoded.messageBytes, sponsor.address, sponsorSignature)).toBe(true);
    expect(isValidSignature(decoded.messageBytes, wallet.address, walletSignature)).toBe(true);
    expect(isValidSignature(decoded.messageBytes, wallet.address, sponsorSignature)).toBe(false);
    expect(isValidSignature(decoded.messageBytes, wallet.address, new Uint8Array(64))).toBe(false);
    const tampered = new Uint8Array(decoded.messageBytes);
    tampered[tampered.length - 1] = (tampered.at(-1) ?? 0) ^ 0xff;
    expect(isValidSignature(tampered, sponsor.address, sponsorSignature)).toBe(false);
    expect(isValidSignature(decoded.messageBytes, "not-a-key", sponsorSignature)).toBe(false);
  });

  it("uses the first signature, base58, as the transaction id", () => {
    const sponsor = createTestWallet();
    const built = buildTestTransaction({ version: 0, signers: [sponsor] });
    const signature = built.signatureBy(sponsor);
    expect(transactionSignature(decodeTransaction(built.serialize([signature])))).toBe(
      bs58.encode(signature),
    );
  });

  it("fingerprints the message so a different message never matches", () => {
    const signer = createTestWallet();
    const first = buildTestTransaction({ version: 0, signers: [signer] });
    const second = buildTestTransaction({ version: 0, signers: [signer] });
    expect(messageFingerprint(first.messageBytes)).toBe(messageFingerprint(first.messageBytes));
    expect(messageFingerprint(first.messageBytes)).not.toBe(
      messageFingerprint(second.messageBytes),
    );
  });

  describe("refuses malformed bytes", () => {
    const sponsor = createTestWallet();
    const wallet = createTestWallet();
    const built = buildTestTransaction({ version: 0, signers: [sponsor, wallet] });
    const valid = built.serialize([built.signatureBy(sponsor), null]);

    it.each([
      ["no bytes at all", new Uint8Array()],
      ["a truncated message", valid.subarray(0, valid.length - 3)],
      ["trailing bytes", new Uint8Array([...valid, 0])],
      [
        "fewer signature slots than the message requires",
        new Uint8Array([...encodeCompactU16(1), ...new Uint8Array(64), ...built.messageBytes]),
      ],
      [
        "an unsupported message version",
        new Uint8Array([...valid.subarray(0, 129), 0x81, ...valid.subarray(130)]),
      ],
      ["a non-minimal length prefix", new Uint8Array([0x80, 0x00])],
      ["a length prefix longer than three bytes", new Uint8Array([0xff, 0xff, 0xff, 0x01])],
      ["more bytes than Solana allows", new Uint8Array(MAXIMUM_TRANSACTION_BYTES + 1)],
    ])("%s", (_description, bytes) => {
      expect(() => decodeTransaction(bytes)).toThrow(TransactionDecodeError);
    });

    it("a message that requires no signer", () => {
      const noSigner = new Uint8Array(valid);
      // Version byte is at 129 (1 length byte + 2 * 64 signature bytes); the signer count follows it.
      noSigner[130] = 0;
      expect(() => decodeTransaction(noSigner)).toThrow(TransactionDecodeError);
    });

    it("a read-only fee payer", () => {
      const readonlyPayer = new Uint8Array(valid);
      readonlyPayer[131] = 2;
      expect(() => decodeTransaction(readonlyPayer)).toThrow(TransactionDecodeError);
    });
  });
});

describe("base64", () => {
  it("round-trips bytes", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252]);
    expect(decodeBase64Strict(encodeBase64(bytes))).toEqual(bytes);
  });

  it.each(["not base64!", "QUJD=", "QUJ"])("refuses malformed text %s", (text) => {
    expect(() => decodeBase64Strict(text)).toThrow(TransactionDecodeError);
  });
});
