// File: apps/web/src/lib/chop-index/choppiness-index.ts
// Purpose: the standard Choppiness Index (E. W. Dreiss), length 14 on daily candles, which is the Snibbu
// CHOP score (plan section 1), plus the true-range helpers the regime rules reuse.
//
//   CHOP(n) = 100 * log10( sum of the last n true ranges / (highest high - lowest low over those n days) )
//             / log10(n)
//
// True range uses the previous day's close: max(high, previous close) - min(low, previous close). This is
// the same definition charting platforms use (TradingView's `ta.chop` / `atr(1)`), so a day's score can be
// checked against a chart, which is T8's done check. 100 means the market moved back and forth over its
// whole range every day (fully sideways); values near 0 mean it moved one way with almost no overlap.

import type { DailyCandle } from "./daily-candles";

/** Length of the CHOP window in days (plan section 1). */
export const CHOP_LENGTH_DAYS = 14;

/** One day's CHOP score. */
export interface ChoppinessReading {
  readonly dayStartUnixSeconds: number;
  /** 0 to 100, or null when the window's high equals its low (no range, the formula is undefined). */
  readonly score: number | null;
}

/** True range of `candles[index]`, which needs the previous candle's close. */
export function trueRangeAt(candles: readonly DailyCandle[], index: number): number {
  const currentCandle = candles[index];
  const previousCandle = candles[index - 1];
  if (currentCandle === undefined || previousCandle === undefined) {
    throw new RangeError(
      `trueRangeAt needs a candle and its predecessor at index ${String(index)}`,
    );
  }
  return (
    Math.max(currentCandle.high, previousCandle.close) -
    Math.min(currentCandle.low, previousCandle.close)
  );
}

/**
 * Computes one CHOP reading for the window that ends at `endIndex` (inclusive). The window needs
 * `lengthDays` candles plus one before it for the first true range, so `endIndex >= lengthDays`.
 */
export function computeChoppinessAt(
  candles: readonly DailyCandle[],
  endIndex: number,
  lengthDays: number = CHOP_LENGTH_DAYS,
): ChoppinessReading {
  if (!Number.isInteger(lengthDays) || lengthDays < 2) {
    throw new RangeError(
      `CHOP length must be a whole number of at least 2, got ${String(lengthDays)}`,
    );
  }
  const endCandle = candles[endIndex];
  if (endCandle === undefined || endIndex < lengthDays) {
    throw new RangeError(
      `CHOP(${String(lengthDays)}) at index ${String(endIndex)} needs ${String(lengthDays + 1)} candles up to that index`,
    );
  }
  let trueRangeSum = 0;
  let highestHigh = Number.NEGATIVE_INFINITY;
  let lowestLow = Number.POSITIVE_INFINITY;
  for (let windowIndex = endIndex - lengthDays + 1; windowIndex <= endIndex; windowIndex += 1) {
    const windowCandle = candles[windowIndex];
    if (windowCandle === undefined) {
      throw new RangeError(`Missing candle at index ${String(windowIndex)}`);
    }
    trueRangeSum += trueRangeAt(candles, windowIndex);
    highestHigh = Math.max(highestHigh, windowCandle.high);
    lowestLow = Math.min(lowestLow, windowCandle.low);
  }
  const windowRange = highestHigh - lowestLow;
  if (windowRange <= 0 || trueRangeSum <= 0) {
    return { dayStartUnixSeconds: endCandle.dayStartUnixSeconds, score: null };
  }
  const rawScore = (100 * Math.log10(trueRangeSum / windowRange)) / Math.log10(lengthDays);
  // Sum of true ranges is always >= the window range in exact arithmetic, and <= range * n bounds the top;
  // clamp only to absorb floating-point error at the edges.
  const score = Math.min(100, Math.max(0, rawScore));
  return { dayStartUnixSeconds: endCandle.dayStartUnixSeconds, score };
}

/** CHOP readings for every candle that has a full window behind it, oldest first. */
export function computeChoppinessSeries(
  candles: readonly DailyCandle[],
  lengthDays: number = CHOP_LENGTH_DAYS,
): ChoppinessReading[] {
  const readings: ChoppinessReading[] = [];
  for (let endIndex = lengthDays; endIndex < candles.length; endIndex += 1) {
    readings.push(computeChoppinessAt(candles, endIndex, lengthDays));
  }
  return readings;
}

/**
 * Average true range over the `lengthDays` days that end the day BEFORE `index`: the "normal daily swing"
 * a Dodo day is measured against. Returns null when there is not enough history.
 */
export function averageTrueRangeBefore(
  candles: readonly DailyCandle[],
  index: number,
  lengthDays: number = CHOP_LENGTH_DAYS,
): number | null {
  const firstIndex = index - lengthDays;
  if (firstIndex < 1) {
    return null;
  }
  let trueRangeSum = 0;
  for (let windowIndex = firstIndex; windowIndex < index; windowIndex += 1) {
    trueRangeSum += trueRangeAt(candles, windowIndex);
  }
  return trueRangeSum / lengthDays;
}
