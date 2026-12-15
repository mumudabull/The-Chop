// File: apps/chop-api/src/funds/solana-transaction.ts
// Purpose: reads and checks the Solana transactions that deposit and withdraw (T5) pass through chop-api. Imperial's
// POST /deposit/build-tx returns a base64 VersionedTransaction that Imperial has already signed as fee sponsor; the
// wallet adds its signature in the browser and chop-api submits it. This module decodes the wire format (signatures,
// message header, account keys, blockhash, instructions, address table lookups), lists the required signers, and
// verifies every ed25519 signature over the exact message bytes, so chop-api only ever submits a transaction that is
// byte-for-byte the one Imperial built and that every required signer has signed.
//
// Why a hand-written decoder instead of @solana/web3.js or @solana/kit: chop-api only needs to read the wire format
// and verify signatures, never build transactions or hold keys. The format is small and fixed (Solana docs,
// "Transactions" and "Versioned Transactions"), node:crypto already verifies ed25519, and a ~200-line decoder with
// tests avoids pulling a large client library into the server for three fields.

import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import bs58 from "bs58";

export const SIGNATURE_BYTES = 64;
export const PUBLIC_KEY_BYTES = 32;
const BLOCKHASH_BYTES = 32;
/** Solana's packet limit: a serialized transaction can be at most 1,232 bytes. */
export const MAXIMUM_TRANSACTION_BYTES = 1_232;
/** The high bit of the first message byte marks a versioned message; the low seven bits carry the version. */
const VERSION_PREFIX_MASK = 0x80;
/** DER prefix of an SPKI-wrapped ed25519 public key (RFC 8410); the 32 raw key bytes follow it. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export type TransactionVersion = "legacy" | 0;

export interface DecodedTransaction {
  readonly version: TransactionVersion;
  /** One 64-byte slot per required signer, in signer order. An all-zero slot has not been signed yet. */
  readonly signatures: readonly Uint8Array[];
  /** The exact bytes every signature covers. */
  readonly messageBytes: Uint8Array;
  /** Base58 addresses of the required signers: the first `signatures.length` static account keys. */
  readonly signerAddresses: readonly string[];
  /** Base58 recent blockhash; the transaction stops being valid about 60 to 90 seconds after it. */
  readonly recentBlockhash: string;
}

/** Why bytes could not be read as a transaction. Phrased for logs and tests; the browser gets a generic message. */
export class TransactionDecodeError extends Error {
  constructor(reason: string) {
    super(`Not a valid Solana transaction: ${reason}`);
    this.name = "TransactionDecodeError";
  }
}

/** A forward-only reader over the transaction bytes that fails on any read past the end. */
class ByteReader {
  #offset = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get offset(): number {
    return this.#offset;
  }

  get remaining(): number {
    return this.bytes.length - this.#offset;
  }

  readByte(field: string): number {
    const value = this.bytes[this.#offset];
    if (value === undefined) {
      throw new TransactionDecodeError(`ended while reading ${field}`);
    }
    this.#offset += 1;
    return value;
  }

  readBytes(length: number, field: string): Uint8Array {
    if (length > this.remaining) {
      throw new TransactionDecodeError(`ended while reading ${field}`);
    }
    const slice = this.bytes.subarray(this.#offset, this.#offset + length);
    this.#offset += length;
    return slice;
  }

  /**
   * Solana's compact-u16 ("shortvec"): seven bits per byte, least significant first, high bit set while more bytes
   * follow, at most three bytes. Non-minimal encodings and values over 65,535 are refused, as the runtime does.
   */
  readCompactU16(field: string): number {
    let value = 0;
    for (let byteIndex = 0; byteIndex < 3; byteIndex += 1) {
      const byte = this.readByte(field);
      const sevenBits = byte & 0x7f;
      if (byteIndex === 2 && byte > 0x03) {
        throw new TransactionDecodeError(`${field} length is larger than 65,535`);
      }
      value |= sevenBits << (7 * byteIndex);
      if ((byte & 0x80) === 0) {
        if (byteIndex > 0 && byte === 0) {
          throw new TransactionDecodeError(`${field} length is not minimally encoded`);
        }
        return value;
      }
    }
    throw new TransactionDecodeError(`${field} length is longer than three bytes`);
  }
}

/** Decodes a serialized legacy or version 0 transaction. Throws TransactionDecodeError on anything malformed. */
export function decodeTransaction(transactionBytes: Uint8Array): DecodedTransaction {
  if (transactionBytes.length > MAXIMUM_TRANSACTION_BYTES) {
    throw new TransactionDecodeError(
      `it is ${String(transactionBytes.length)} bytes, over Solana's ${String(MAXIMUM_TRANSACTION_BYTES)}`,
    );
  }
  const reader = new ByteReader(transactionBytes);

  const signatureCount = reader.readCompactU16("signature count");
  const signatures: Uint8Array[] = [];
  for (let index = 0; index < signatureCount; index += 1) {
    signatures.push(reader.readBytes(SIGNATURE_BYTES, "signatures"));
  }

  const messageStart = reader.offset;
  const firstMessageByte = reader.readByte("message header");
  let version: TransactionVersion;
  let requiredSignatureCount: number;
  if ((firstMessageByte & VERSION_PREFIX_MASK) !== 0) {
    const versionNumber = firstMessageByte & ~VERSION_PREFIX_MASK;
    if (versionNumber !== 0) {
      throw new TransactionDecodeError(`message version ${String(versionNumber)} is not supported`);
    }
    version = 0;
    requiredSignatureCount = reader.readByte("message header");
  } else {
    version = "legacy";
    requiredSignatureCount = firstMessageByte;
  }
  const readonlySignedCount = reader.readByte("message header");
  reader.readByte("message header"); // read-only unsigned account count; not needed here

  const accountKeyCount = reader.readCompactU16("account key count");
  const accountKeys: Uint8Array[] = [];
  for (let index = 0; index < accountKeyCount; index += 1) {
    accountKeys.push(reader.readBytes(PUBLIC_KEY_BYTES, "account keys"));
  }
  const recentBlockhash = reader.readBytes(BLOCKHASH_BYTES, "recent blockhash");

  const instructionCount = reader.readCompactU16("instruction count");
  for (let index = 0; index < instructionCount; index += 1) {
    reader.readByte("instruction program index");
    reader.readBytes(reader.readCompactU16("instruction account count"), "instruction accounts");
    reader.readBytes(reader.readCompactU16("instruction data length"), "instruction data");
  }

  if (version === 0) {
    const lookupCount = reader.readCompactU16("address table lookup count");
    for (let index = 0; index < lookupCount; index += 1) {
      reader.readBytes(PUBLIC_KEY_BYTES, "address table key");
      reader.readBytes(reader.readCompactU16("writable index count"), "writable indexes");
      reader.readBytes(reader.readCompactU16("read-only index count"), "read-only indexes");
    }
  }

  if (reader.remaining !== 0) {
    throw new TransactionDecodeError(`${String(reader.remaining)} unread bytes after the message`);
  }
  if (requiredSignatureCount === 0) {
    throw new TransactionDecodeError("the message requires no signer");
  }
  if (signatureCount !== requiredSignatureCount) {
    throw new TransactionDecodeError(
      `it carries ${String(signatureCount)} signature slots but the message requires ${String(requiredSignatureCount)}`,
    );
  }
  if (requiredSignatureCount > accountKeyCount) {
    throw new TransactionDecodeError("the message requires more signers than it lists accounts");
  }
  if (readonlySignedCount >= requiredSignatureCount) {
    // The first signer pays the fee and must be writable.
    throw new TransactionDecodeError("the fee payer is marked read-only");
  }

  return {
    version,
    signatures,
    messageBytes: transactionBytes.subarray(messageStart),
    signerAddresses: accountKeys
      .slice(0, requiredSignatureCount)
      .map((publicKey) => bs58.encode(publicKey)),
    recentBlockhash: bs58.encode(recentBlockhash),
  };
}

/** True when a signature slot is still empty (64 zero bytes), which is how unsigned slots are serialized. */
export function isEmptySignature(signature: Uint8Array): boolean {
  return signature.every((byte) => byte === 0);
}

function toEd25519PublicKey(address: string): KeyObject {
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(bs58.decode(address))]),
    format: "der",
    type: "spki",
  });
}

/** Verifies one signer's ed25519 signature over the message bytes. An empty slot is never valid. */
export function isValidSignature(
  messageBytes: Uint8Array,
  signerAddress: string,
  signature: Uint8Array,
): boolean {
  if (signature.length !== SIGNATURE_BYTES || isEmptySignature(signature)) {
    return false;
  }
  try {
    // ed25519 signs the message bytes directly (no prehash), so the digest algorithm argument is null.
    return verify(null, messageBytes, toEd25519PublicKey(signerAddress), signature);
  } catch {
    return false;
  }
}

/** The signer slot that belongs to `address`, or -1 when the address is not a required signer. */
export function signerIndexOf(transaction: DecodedTransaction, address: string): number {
  return transaction.signerAddresses.indexOf(address);
}

/** A transaction's id on Solana: the base58 of its first signature (the fee payer's). */
export function transactionSignature(transaction: DecodedTransaction): string {
  const firstSignature = transaction.signatures[0];
  if (firstSignature === undefined) {
    throw new TransactionDecodeError("it has no signatures");
  }
  return bs58.encode(firstSignature);
}

/** SHA-256 of the message bytes, hex encoded: identifies a built transaction independently of its signatures. */
export function messageFingerprint(messageBytes: Uint8Array): string {
  return createHash("sha256").update(messageBytes).digest("hex");
}

/** Decodes base64 text strictly: the text must round-trip, so stray characters or bad padding are refused. */
export function decodeBase64Strict(text: string): Uint8Array {
  const bytes = Buffer.from(text, "base64");
  if (bytes.toString("base64") !== text) {
    throw new TransactionDecodeError("the base64 text is malformed");
  }
  return new Uint8Array(bytes);
}

export function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
