// File: apps/web/src/lib/funds/transaction-bytes.ts
// Purpose: the little the browser needs to know about a Solana transaction for deposit and withdraw (T5): base64
// conversion for the wallet's Uint8Array interface, and a check that the transaction the wallet hands back still
// carries exactly the message chop-api prepared (a wallet that adds or changes instructions would invalidate
// Imperial's sponsor signature). chop-api repeats every check and verifies all signatures before submitting.

/** Solana's compact-u16 length prefix: seven bits per byte, low bits first, at most three bytes. */
function readCompactU16(
  bytes: Uint8Array,
): { readonly value: number; readonly length: number } | null {
  let value = 0;
  for (let byteIndex = 0; byteIndex < 3; byteIndex += 1) {
    const byte = bytes[byteIndex];
    if (byte === undefined) {
      return null;
    }
    value |= (byte & 0x7f) << (7 * byteIndex);
    if ((byte & 0x80) === 0) {
      return { value, length: byteIndex + 1 };
    }
  }
  return null;
}

const SIGNATURE_BYTES = 64;

/** The message bytes of a serialized transaction (everything after the signature slots), or null if malformed. */
export function readMessageBytes(transaction: Uint8Array): Uint8Array | null {
  const signatureCount = readCompactU16(transaction);
  if (signatureCount === null) {
    return null;
  }
  const messageStart = signatureCount.length + signatureCount.value * SIGNATURE_BYTES;
  return messageStart < transaction.length ? transaction.subarray(messageStart) : null;
}

/** True when both transactions carry byte-for-byte the same message (signatures may differ). */
export function haveSameMessage(prepared: Uint8Array, signed: Uint8Array): boolean {
  const preparedMessage = readMessageBytes(prepared);
  const signedMessage = readMessageBytes(signed);
  if (preparedMessage === null || signedMessage === null) {
    return false;
  }
  return (
    preparedMessage.length === signedMessage.length &&
    preparedMessage.every((byte, index) => byte === signedMessage[index])
  );
}

export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
