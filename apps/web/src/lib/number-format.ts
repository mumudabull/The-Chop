// File: apps/web/src/lib/number-format.ts
// Purpose: one set of number formatters for every price, size, percentage and signed value in The Chop
// (passdown 2.3 and 2.5). Output is locale-fixed (en-US grouping, ASCII minus) so server and browser
// render identical text and numbers line up in tabular columns.

/** Locale used for every number on screen. Fixed so server rendering and hydration always agree. */
export const NUMBER_LOCALE = "en-US";

/** Direction of a displayed signed value, after rounding to the digits actually shown. */
export type SignDirection = "gain" | "loss" | "flat";

/** Upper bound on fraction digits accepted by Intl.NumberFormat. */
const MAXIMUM_SUPPORTED_FRACTION_DIGITS = 20;

function assertFiniteNumber(value: number, formatterName: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${formatterName} received a non-finite value: ${String(value)}`);
  }
}

function assertFractionDigits(fractionDigits: number, formatterName: string): void {
  if (
    !Number.isInteger(fractionDigits) ||
    fractionDigits < 0 ||
    fractionDigits > MAXIMUM_SUPPORTED_FRACTION_DIGITS
  ) {
    throw new RangeError(
      `${formatterName} needs a whole number of fraction digits from 0 to ${MAXIMUM_SUPPORTED_FRACTION_DIGITS}, got ${String(fractionDigits)}`,
    );
  }
}

// Intl.NumberFormat construction is comparatively expensive and tables format thousands of cells, so
// formatters are cached per option set.
const numberFormatCache = new Map<string, Intl.NumberFormat>();

function getNumberFormat(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const cacheKey = JSON.stringify(options);
  const cachedFormat = numberFormatCache.get(cacheKey);
  if (cachedFormat !== undefined) {
    return cachedFormat;
  }
  const createdFormat = new Intl.NumberFormat(NUMBER_LOCALE, options);
  numberFormatCache.set(cacheKey, createdFormat);
  return createdFormat;
}

/**
 * Rounds half away from zero at the given digits using the same decimal string Intl would display, so the
 * reported direction always matches the visible sign.
 */
function roundForDisplay(value: number, fractionDigits: number): number {
  const displayedText = getNumberFormat({
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    useGrouping: false,
  }).format(value);
  return Number(displayedText);
}

/**
 * Formats a plain number with grouping, for sizes and counts.
 * Shows at least `minimumFractionDigits` and at most `maximumFractionDigits` digits after the point.
 */
export function formatNumber(
  value: number,
  minimumFractionDigits = 0,
  maximumFractionDigits = minimumFractionDigits,
): string {
  assertFiniteNumber(value, "formatNumber");
  assertFractionDigits(minimumFractionDigits, "formatNumber");
  assertFractionDigits(maximumFractionDigits, "formatNumber");
  if (maximumFractionDigits < minimumFractionDigits) {
    throw new RangeError("formatNumber needs maximumFractionDigits >= minimumFractionDigits");
  }
  return getNumberFormat({ minimumFractionDigits, maximumFractionDigits }).format(value);
}

/** Formats a price with a fixed number of decimals (each market has its own tick precision). */
export function formatPrice(value: number, fractionDigits: number): string {
  assertFiniteNumber(value, "formatPrice");
  assertFractionDigits(fractionDigits, "formatPrice");
  return getNumberFormat({
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * Formats a value already expressed in percent points (1.2 means 1.2%).
 * With `signed`, non-zero values carry a leading "+" or "-"; a value that rounds to zero carries no sign.
 */
export function formatPercent(value: number, fractionDigits: number, signed = false): string {
  assertFiniteNumber(value, "formatPercent");
  assertFractionDigits(fractionDigits, "formatPercent");
  const roundedValue = roundForDisplay(value, fractionDigits);
  const formattedMagnitude = getNumberFormat({
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(Math.abs(roundedValue));
  return `${signed ? signPrefix(roundedValue) : roundedValue < 0 ? "-" : ""}${formattedMagnitude}%`;
}

/**
 * Formats a signed amount such as PnL or funding ("+12.40", "-8.15", "0.00"). The sign is explicit on
 * every non-zero value because colour is never used to carry gain or loss (passdown 2.3).
 */
export function formatSignedNumber(value: number, fractionDigits: number): string {
  assertFiniteNumber(value, "formatSignedNumber");
  assertFractionDigits(fractionDigits, "formatSignedNumber");
  const roundedValue = roundForDisplay(value, fractionDigits);
  const formattedMagnitude = getNumberFormat({
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(Math.abs(roundedValue));
  return `${signPrefix(roundedValue)}${formattedMagnitude}`;
}

/** Direction of a value once rounded to the digits shown, so "-0.001" at two digits reads as flat. */
export function getSignDirection(value: number, fractionDigits: number): SignDirection {
  assertFiniteNumber(value, "getSignDirection");
  assertFractionDigits(fractionDigits, "getSignDirection");
  const roundedValue = roundForDisplay(value, fractionDigits);
  if (roundedValue > 0) {
    return "gain";
  }
  if (roundedValue < 0) {
    return "loss";
  }
  return "flat";
}

function signPrefix(roundedValue: number): string {
  if (roundedValue > 0) {
    return "+";
  }
  if (roundedValue < 0) {
    return "-";
  }
  return "";
}

/** USDC has 6 decimals on Solana: 1_000_000 base units are 1 USDC. */
export const USDC_BASE_UNITS_PER_USDC = 1_000_000;

/**
 * Formats a USDC amount given in base units with two decimals, rounding down to the cent so an available
 * balance is never shown higher than it is (999_999 base units show as "0.99", not "1.00").
 */
export function formatUsdcBaseUnits(baseUnits: number): string {
  if (!Number.isSafeInteger(baseUnits) || baseUnits < 0) {
    throw new RangeError(
      `formatUsdcBaseUnits needs a non-negative whole number, got ${String(baseUnits)}`,
    );
  }
  const wholeCents = Math.floor(baseUnits / (USDC_BASE_UNITS_PER_USDC / 100));
  return formatNumber(wholeCents / 100, 2, 2);
}

/** Below this many whole USDC the compact format shows the full amount with cents. */
const COMPACT_USDC_THRESHOLD = 100_000;
/** Base units in a tenth of a thousand USDC (100 USDC) and in a tenth of a million USDC (100,000 USDC). */
const BASE_UNITS_PER_TENTH_THOUSAND = USDC_BASE_UNITS_PER_USDC * 100;
const BASE_UNITS_PER_TENTH_MILLION = USDC_BASE_UNITS_PER_USDC * 100_000;

/**
 * Formats a USDC balance for tight spaces such as the phone bar's balance pill: the full amount with cents
 * below 100,000 USDC ("12,345.67"), then thousands below a million and millions above with one decimal ("123.4K", "12.3M"). Every
 * step rounds down, so an available balance is never shown higher than it is. The full amount belongs in
 * the element's accessible name.
 */
export function formatUsdcBaseUnitsCompact(baseUnits: number): string {
  if (!Number.isSafeInteger(baseUnits) || baseUnits < 0) {
    throw new RangeError(
      `formatUsdcBaseUnitsCompact needs a non-negative whole number, got ${String(baseUnits)}`,
    );
  }
  const wholeUsdc = Math.floor(baseUnits / USDC_BASE_UNITS_PER_USDC);
  if (wholeUsdc < COMPACT_USDC_THRESHOLD) {
    return formatUsdcBaseUnits(baseUnits);
  }
  if (wholeUsdc < COMPACT_USDC_THRESHOLD * 10) {
    return `${formatNumber(Math.floor(baseUnits / BASE_UNITS_PER_TENTH_THOUSAND) / 10, 1, 1)}K`;
  }
  return `${formatNumber(Math.floor(baseUnits / BASE_UNITS_PER_TENTH_MILLION) / 10, 1, 1)}M`;
}
