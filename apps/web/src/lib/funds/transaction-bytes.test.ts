// File: apps/web/src/lib/funds/transaction-bytes.test.ts
// Purpose: unit tests for the browser's transaction checks (T5): reading the message after the signature slots,
// detecting a wallet that changed the message while signing, reading the transaction's signature before submitting,
// and base64 round trips.

import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  bytesToBase64,
  haveSameMessage,
  readMessageBytes,
  readTransactionSignature,
} from "./transaction-bytes";

const SIGNATURE_BYTES = 64;

/** A serialized transaction: compact-u16 signature count, the signature slots, then the message bytes. */
function serializeTransaction(signatures: readonly Uint8Array[], message: Uint8Array): Uint8Array {
  if (signatures.length > 127) {
    throw new Error("test helper writes one-byte signature counts only");
  }
  const bytes = new Uint8Array(1 + signatures.length * SIGNATURE_BYTES + message.length);
  bytes[0] = signatures.length;
  signatures.forEach((signature, index) => {
    bytes.set(signature, 1 + index * SIGNATURE_BYTES);
  });
  bytes.set(message, 1 + signatures.length * SIGNATURE_BYTES);
  return bytes;
}

function filledSignature(value: number): Uint8Array {
  return new Uint8Array(SIGNATURE_BYTES).fill(value);
}

const MESSAGE = Uint8Array.from([0x80, 1, 0, 1, 3, 9, 8, 7, 6, 5, 4, 3, 2, 1]);

describe("readMessageBytes", () => {
  it("returns the bytes after the signature slots", () => {
    const transaction = serializeTransaction([filledSignature(1), filledSignature(0)], MESSAGE);
    expect(Array.from(readMessageBytes(transaction) ?? [])).toEqual(Array.from(MESSAGE));
  });

  it("reads a multi-byte compact-u16 signature count", () => {
    // 128 signatures is encoded as 0x80 0x01; the message starts after 2 + 128 * 64 bytes.
    const signatureCount = 128;
    const transaction = new Uint8Array(2 + signatureCount * SIGNATURE_BYTES + MESSAGE.length);
    transaction[0] = 0x80;
    transaction[1] = 0x01;
    transaction.set(MESSAGE, 2 + signatureCount * SIGNATURE_BYTES);
    expect(Array.from(readMessageBytes(transaction) ?? [])).toEqual(Array.from(MESSAGE));
  });

  it("returns null for an empty buffer, a truncated count or no message", () => {
    expect(readMessageBytes(new Uint8Array())).toBeNull();
    expect(readMessageBytes(Uint8Array.from([0x80]))).toBeNull();
    expect(readMessageBytes(Uint8Array.from([0xff, 0xff, 0xff, 0x01]))).toBeNull();
    expect(
      readMessageBytes(serializeTransaction([filledSignature(0)], new Uint8Array())),
    ).toBeNull();
  });
});

describe("haveSameMessage", () => {
  const prepared = serializeTransaction([filledSignature(7), filledSignature(0)], MESSAGE);

  it("accepts a signed copy whose only change is the wallet's signature", () => {
    const signed = serializeTransaction([filledSignature(7), filledSignature(9)], MESSAGE);
    expect(haveSameMessage(prepared, signed)).toBe(true);
  });

  it("refuses a copy whose message changed by one byte", () => {
    const alteredMessage = MESSAGE.slice();
    alteredMessage[alteredMessage.length - 1] = 0xee;
    const signed = serializeTransaction([filledSignature(7), filledSignature(9)], alteredMessage);
    expect(haveSameMessage(prepared, signed)).toBe(false);
  });

  it("refuses a copy with an added instruction (a longer message)", () => {
    const longerMessage = Uint8Array.from([...MESSAGE, 0x02]);
    const signed = serializeTransaction([filledSignature(7), filledSignature(9)], longerMessage);
    expect(haveSameMessage(prepared, signed)).toBe(false);
  });

  it("refuses malformed input on either side", () => {
    expect(haveSameMessage(prepared, new Uint8Array())).toBe(false);
    expect(haveSameMessage(new Uint8Array(), prepared)).toBe(false);
  });
});

describe("base64 conversion", () => {
  it("round trips every byte value", () => {
    const allBytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    const text = bytesToBase64(allBytes);
    expect(text).toBe(Buffer.from(allBytes).toString("base64"));
    expect(Array.from(base64ToBytes(text))).toEqual(Array.from(allBytes));
  });
});

describe("readTransactionSignature", () => {
  it("returns the first signature in base58, the transaction's id on Solana", () => {
    const firstSignature = Uint8Array.from({ length: 64 }, (_, index) => index + 1);
    const transaction = serializeTransaction([firstSignature, filledSignature(9)], MESSAGE);
    expect(readTransactionSignature(transaction)).toBe(bs58.encode(firstSignature));
  });

  it("returns null while the first slot is empty, with no signatures, or for malformed bytes", () => {
    expect(
      readTransactionSignature(serializeTransaction([filledSignature(0)], MESSAGE)),
    ).toBeNull();
    expect(readTransactionSignature(serializeTransaction([], MESSAGE))).toBeNull();
    expect(readTransactionSignature(Uint8Array.from([1, 2, 3]))).toBeNull();
    expect(readTransactionSignature(new Uint8Array())).toBeNull();
  });
});
