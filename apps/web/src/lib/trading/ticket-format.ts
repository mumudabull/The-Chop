// File: apps/web/src/lib/trading/ticket-format.ts
// Purpose: number formatting for the order ticket, built on lib/number-format.ts so every figure uses the same
// locale and tabular rules: USD to the cent, fee rates in bps without trailing zeros, prices at the market's own
// precision, and percentages (unsigned and signed) for distances and break-even moves. A missing value is never
// shown as zero.

import { formatNumber, formatPercent, formatPrice } from "../number-format";

/** "1,234.56" */
export function formatUsd(value: number): string {
  return formatNumber(value, 2, 2);
}

/** "1", "2.5", "0.25": a fee rate in bps, at most two decimals. */
export function formatBps(bps: number): string {
  return formatNumber(bps, 0, 2);
}

/** A price at the market's precision; markets quote up to 12 decimals, display stops at 8. */
export function formatTicketPrice(value: number, priceDecimals: number): string {
  return formatPrice(value, Math.min(8, Math.max(0, priceDecimals)));
}

/** "9.02%": an unsigned distance or move. Small values keep three decimals so they never read as zero. */
export function formatMovePercent(percent: number): string {
  return formatPercent(Math.abs(percent), Math.abs(percent) < 0.1 ? 3 : 2);
}

/** "+0.431%" or "-9.02%": a signed price move, with the same precision rule as formatMovePercent. */
export function formatSignedMovePercent(percent: number): string {
  return formatPercent(percent, Math.abs(percent) < 0.1 ? 3 : 2, true);
}
