// File: apps/chop-api/src/funds/associated-token-account.ts
// Purpose: derives a wallet's associated token account (ATA) address for a mint, the account Imperial's build-tx moves
// deposits from (spec, BuildDepositTxRequest.mode: "transfer from the wallet's USDC ATA"). The deposit maximum is that
// account's balance, not the sum of every USDC account the wallet owns. Derivation follows Solana's program derived
// address rules: SHA-256 over the seeds, a bump byte, the program id and "ProgramDerivedAddress", taking the first
// bump from 255 down whose hash is not a valid ed25519 point. Pure computation, no network.

import { createHash } from "node:crypto";
import bs58 from "bs58";

/** The classic SPL Token program, which owns Circle's USDC mint on Solana. */
export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
/** The Associated Token Account program. */
export const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

const PROGRAM_DERIVED_ADDRESS_MARKER = Buffer.from("ProgramDerivedAddress", "utf8");

// ed25519 curve constants: field prime p = 2^255 - 19 and d = -121665 / 121666 mod p.
const FIELD_PRIME = 2n ** 255n - 19n;
const CURVE_D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;

function modulo(value: bigint): bigint {
  const remainder = value % FIELD_PRIME;
  return remainder >= 0n ? remainder : remainder + FIELD_PRIME;
}

function modularPower(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  let factor = modulo(base);
  let remaining = exponent;
  while (remaining > 0n) {
    if ((remaining & 1n) === 1n) {
      result = modulo(result * factor);
    }
    factor = modulo(factor * factor);
    remaining >>= 1n;
  }
  return result;
}

/**
 * True when 32 bytes decode to a point on the ed25519 curve, matching the check Solana's runtime applies before
 * accepting a program derived address (curve25519-dalek's CompressedEdwardsY::decompress). The encoding is y
 * little-endian with the sign of x in the top bit; like dalek, y is taken mod p and the sign bit does not affect the
 * answer. A point exists when x^2 = (y^2 - 1) / (d * y^2 + 1) has a square root mod p, which Euler's criterion decides.
 */
export function isOnEd25519Curve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) {
    return false;
  }
  const littleEndian = Uint8Array.from(bytes);
  littleEndian[31] = (littleEndian[31] ?? 0) & 0x7f;
  let y = 0n;
  for (let index = 31; index >= 0; index -= 1) {
    y = (y << 8n) | BigInt(littleEndian[index] ?? 0);
  }
  y = modulo(y);
  const ySquared = modulo(y * y);
  const numerator = modulo(ySquared - 1n);
  const denominator = modulo(CURVE_D * ySquared + 1n);
  const xSquared = modulo(numerator * modularPower(denominator, FIELD_PRIME - 2n));
  if (xSquared === 0n) {
    return true;
  }
  // Euler's criterion: a non-zero value is a square mod p exactly when value^((p-1)/2) = 1.
  return modularPower(xSquared, (FIELD_PRIME - 1n) / 2n) === 1n;
}

/** Solana's findProgramAddress: the first bump from 255 down whose derived address is off the curve. */
export function findProgramAddress(seeds: readonly Uint8Array[], programId: string): string {
  const programIdBytes = bs58.decode(programId);
  for (let bump = 255; bump >= 0; bump -= 1) {
    const hash = createHash("sha256");
    for (const seed of seeds) {
      hash.update(seed);
    }
    hash.update(Uint8Array.of(bump));
    hash.update(programIdBytes);
    hash.update(PROGRAM_DERIVED_ADDRESS_MARKER);
    const candidate = hash.digest();
    if (!isOnEd25519Curve(candidate)) {
      return bs58.encode(candidate);
    }
  }
  throw new Error("No program derived address exists for these seeds");
}

/** The owner's associated token account for `mint` under the classic SPL Token program. */
export function associatedTokenAddress(owner: string, mint: string): string {
  return findProgramAddress(
    [bs58.decode(owner), bs58.decode(SPL_TOKEN_PROGRAM_ID), bs58.decode(mint)],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
}
