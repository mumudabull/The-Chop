// File: apps/chop-api/src/trading/order-units.ts
// Purpose: exact unit conversions for Imperial order bodies. The browser sends amounts and prices as decimal text
// (what the trader typed), and Imperial wants integers at three scales: µUSDC and µUSD for sizes, collateral and
// `marketPrice` (x 1e6), and oracle scale for trigger prices (x 1e9). Converting the text digit by digit avoids
// binary floating point, so "0.1" USDC is exactly 100000 base units and a limit price is never off by one tick.

/** USDC and USD amounts in Imperial order bodies use 6 decimals (1_000_000 = $1). */
export const MICRO_DECIMALS = 6;
/** Trigger prices use oracle scale: price x 1e9 (spec, MobileCreateOrderRequest.triggerPrice). */
export const ORACLE_DECIMALS = 9;

/** A non-negative decimal number written with digits and at most one point, as the ticket's inputs produce it. */
const DECIMAL_TEXT_PATTERN = /^(\d+)(?:\.(\d+))?$/;

export class UnitConversionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnitConversionError";
  }
}

/** True when the text is a plain non-negative decimal such as "12", "0.5" or "64.94". */
export function isDecimalText(text: string): boolean {
  return DECIMAL_TEXT_PATTERN.test(text);
}

/**
 * Converts decimal text to an integer at `decimals` places, rounding half up past the last kept digit.
 * Throws when the text is not a decimal or the result would exceed Number.MAX_SAFE_INTEGER (about 9e15, which at
 * 1e9 scale is a price of 9 million USD and at 1e6 scale an amount of 9 billion USD).
 */
export function decimalTextToScaledInteger(text: string, decimals: number): number {
  const match = DECIMAL_TEXT_PATTERN.exec(text);
  if (match === null) {
    throw new UnitConversionError("expected a non-negative decimal number");
  }
  const wholeDigits = match[1] ?? "0";
  const fractionDigits = match[2] ?? "";
  const keptFraction = fractionDigits.slice(0, decimals).padEnd(decimals, "0");
  const firstDroppedDigit = fractionDigits.charAt(decimals);

  // BigInt keeps the arithmetic exact until the final range check.
  let scaled = BigInt(`${wholeDigits}${keptFraction}`);
  if (firstDroppedDigit !== "" && Number(firstDroppedDigit) >= 5) {
    scaled += 1n;
  }
  if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new UnitConversionError("value is too large for an Imperial order");
  }
  return Number(scaled);
}

/**
 * Converts a finite non-negative number to an integer at `decimals` places. Used for amounts chop-api computes
 * itself (size = collateral x leverage). The number is first written with `decimals + 2` fraction digits, which
 * absorbs binary representation error (64.94 is stored as 64.93999...), then converted exactly.
 */
export function numberToScaledInteger(value: number, decimals: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new UnitConversionError("expected a finite, non-negative number");
  }
  return decimalTextToScaledInteger(value.toFixed(decimals + 2), decimals);
}

/** Parses decimal text into a JavaScript number for range checks and display maths (not for order bodies). */
export function decimalTextToNumber(text: string): number {
  if (!isDecimalText(text)) {
    throw new UnitConversionError("expected a non-negative decimal number");
  }
  return Number(text);
}
