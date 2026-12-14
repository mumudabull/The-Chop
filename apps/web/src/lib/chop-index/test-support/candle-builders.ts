// File: apps/web/src/lib/chop-index/test-support/candle-builders.ts
// Purpose: builders for deterministic daily candle series used by the CHOP Index unit tests. Test-only;
// nothing under src/lib imports this outside *.test.ts files.

import { SECONDS_PER_DAY, type DailyCandle } from "../daily-candles";

/** 2026-01-01T00:00:00Z, the first day of every built series. */
export const SERIES_START_UNIX_SECONDS = 1_767_225_600;

export function dayStartAt(dayIndex: number): number {
  return SERIES_START_UNIX_SECONDS + dayIndex * SECONDS_PER_DAY;
}

/** Candles from closes, with each day's high and low `halfRange` either side of the larger/smaller of open and close. */
export function candlesFromCloses(closes: readonly number[], halfRange = 0): DailyCandle[] {
  return closes.map((close, dayIndex) => {
    const open = dayIndex === 0 ? close : (closes[dayIndex - 1] ?? close);
    return {
      dayStartUnixSeconds: dayStartAt(dayIndex),
      open,
      high: Math.max(open, close) + halfRange,
      low: Math.min(open, close) - halfRange,
      close,
    };
  });
}

/** A market that opens and closes at 100 every day inside a fixed 99 to 101 range: fully sideways. */
export function sidewaysCandles(dayCount: number): DailyCandle[] {
  return Array.from({ length: dayCount }, (_unused, dayIndex) => ({
    dayStartUnixSeconds: dayStartAt(dayIndex),
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
}

/** A market whose open, high, low and close all equal 100 + step * day: a straight line. */
export function straightLineCandles(dayCount: number, step: number): DailyCandle[] {
  return Array.from({ length: dayCount }, (_unused, dayIndex) => {
    const price = 100 + step * dayIndex;
    return {
      dayStartUnixSeconds: dayStartAt(dayIndex),
      open: price,
      high: price,
      low: price,
      close: price,
    };
  });
}
