// File: apps/web/src/lib/funds/usdc-amount.ts
// Purpose: exact conversions between typed USDC amounts and USDC base units (6 decimals, 1_000_000 base units are
// 1 USDC) for deposit and withdraw (T5). Typed text is converted with string arithmetic, never floating point, so
// "0.1" is exactly 100_000 base units, and the 25% / 50% / Max shortcuts round down so they never ask for more
// than is available.

import { formatNumber, USDC_BASE_UNITS_PER_USDC } from "../number-format";

export const USDC_DECIMALS = 6;

const DECIMAL_AMOUNT_PATTERN = /^(\d*)(?:\.(\d*))?$/;

/**
 * Converts typed text ("250", "250.5", ".75") to base units. Returns null for text that is not a decimal amount,
 * has more than 6 decimals, or is too large to represent exactly. Empty text and "." return null as well.
 */
export function parseUsdcToBaseUnits(text: string): number | null {
  const trimmed = text.trim();
  const match = DECIMAL_AMOUNT_PATTERN.exec(trimmed);
  if (match === null) {
    return null;
  }
  const wholePart = match[1] ?? "";
  const fractionPart = match[2] ?? "";
  if ((wholePart === "" && fractionPart === "") || fractionPart.length > USDC_DECIMALS) {
    return null;
  }
  const digits = `${wholePart === "" ? "0" : wholePart}${fractionPart.padEnd(USDC_DECIMALS, "0")}`;
  const baseUnits = Number(digits.replace(/^0+(?=\d)/, ""));
  return Number.isSafeInteger(baseUnits) ? baseUnits : null;
}

function assertBaseUnits(baseUnits: number, functionName: string): void {
  if (!Number.isSafeInteger(baseUnits) || baseUnits < 0) {
    throw new RangeError(
      `${functionName} needs a non-negative whole number, got ${String(baseUnits)}`,
    );
  }
}

/** Splits base units into whole USDC and the 6-digit fraction, as strings. */
function splitBaseUnits(baseUnits: number): { readonly whole: string; readonly fraction: string } {
  const text = String(baseUnits).padStart(USDC_DECIMALS + 1, "0");
  return { whole: text.slice(0, -USDC_DECIMALS), fraction: text.slice(-USDC_DECIMALS) };
}

/**
 * Base units as plain text for the amount field: no grouping, no trailing zeros ("250", "0.5", "1204.55"), so
 * the value parses back to exactly the same base units.
 */
export function baseUnitsToInputText(baseUnits: number): string {
  assertBaseUnits(baseUnits, "baseUnitsToInputText");
  const { whole, fraction } = splitBaseUnits(baseUnits);
  const trimmedFraction = fraction.replace(/0+$/, "");
  return trimmedFraction === "" ? whole : `${whole}.${trimmedFraction}`;
}

/**
 * Base units for display with grouping and at least 2 decimals, showing up to all 6 when the amount has them
 * ("1,204.55", "0.000001"). Used where an amount the user chose is repeated back, so nothing is hidden by
 * rounding. Balances use formatUsdcBaseUnits (2 decimals, rounded down) instead.
 */
export function formatUsdcAmount(baseUnits: number): string {
  assertBaseUnits(baseUnits, "formatUsdcAmount");
  const { whole, fraction } = splitBaseUnits(baseUnits);
  const significantFraction = fraction.replace(/0+$/, "").padEnd(2, "0");
  return `${formatNumber(Number(whole))}.${significantFraction}`;
}

/** A share of an amount, rounded down to the base unit: 25% of 1 base unit is 0. */
export function shareOfBaseUnits(baseUnits: number, percent: 25 | 50 | 100): number {
  assertBaseUnits(baseUnits, "shareOfBaseUnits");
  return Math.floor((baseUnits * percent) / 100);
}

/** Whole USDC as a number, for places that only compare magnitudes. */
export function baseUnitsToUsdc(baseUnits: number): number {
  return baseUnits / USDC_BASE_UNITS_PER_USDC;
}
