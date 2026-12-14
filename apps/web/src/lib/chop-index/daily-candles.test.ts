// File: apps/web/src/lib/chop-index/daily-candles.test.ts
// Purpose: checks candle normalization (alignment, ordering, de-duplication, price sanity) and the split
// between finished days and today's forming candle.

import { describe, expect, it } from "vitest";
import {
  closeTimeOfDay,
  DailyCandleValidationError,
  formatUtcDayKey,
  normalizeDailyCandles,
  SECONDS_PER_DAY,
  splitFinishedAndFormingCandles,
  toUtcDayStart,
} from "./daily-candles";
import { dayStartAt, sidewaysCandles } from "./test-support/candle-builders";

describe("normalizeDailyCandles", () => {
  it("aligns to the UTC day, sorts and keeps the last candle for a repeated day", () => {
    const normalized = normalizeDailyCandles([
      { dayStartUnixSeconds: dayStartAt(1) + 5, open: 10, high: 12, low: 9, close: 11 },
      { dayStartUnixSeconds: dayStartAt(0), open: 10, high: 11, low: 9, close: 10 },
      { dayStartUnixSeconds: dayStartAt(1), open: 10, high: 13, low: 9, close: 12 },
    ]);
    expect(normalized.map((candle) => candle.dayStartUnixSeconds)).toEqual([
      dayStartAt(0),
      dayStartAt(1),
    ]);
    expect(normalized[1]?.close).toBe(12);
  });

  it.each([
    { open: 0, high: 1, low: 0, close: 1 },
    { open: 10, high: 9, low: 8, close: 10 },
    { open: 10, high: 12, low: 11, close: 10 },
    { open: Number.NaN, high: 12, low: 9, close: 10 },
  ])("rejects an impossible candle %o", (prices) => {
    expect(() =>
      normalizeDailyCandles([{ dayStartUnixSeconds: dayStartAt(0), ...prices }]),
    ).toThrow(DailyCandleValidationError);
  });
});

describe("splitFinishedAndFormingCandles", () => {
  it("treats today's candle as forming and drops future candles", () => {
    const candles = sidewaysCandles(5);
    const nowUnixSeconds = dayStartAt(3) + 3600;
    const { finishedCandles, formingCandle } = splitFinishedAndFormingCandles(
      candles,
      nowUnixSeconds,
    );
    expect(finishedCandles).toHaveLength(3);
    expect(formingCandle?.dayStartUnixSeconds).toBe(dayStartAt(3));
  });

  it("finishes a day exactly at the next 00:00 UTC", () => {
    const { finishedCandles, formingCandle } = splitFinishedAndFormingCandles(
      sidewaysCandles(2),
      dayStartAt(2),
    );
    expect(finishedCandles).toHaveLength(2);
    expect(formingCandle).toBeNull();
  });
});

describe("day helpers", () => {
  it("floors to the UTC day and formats a stable key", () => {
    expect(toUtcDayStart(dayStartAt(4) + SECONDS_PER_DAY - 1)).toBe(dayStartAt(4));
    expect(formatUtcDayKey(dayStartAt(0))).toBe("2026-01-01");
  });

  it("dates a candle's close at 00:00 UTC on the next day", () => {
    expect(formatUtcDayKey(closeTimeOfDay(dayStartAt(0)))).toBe("2026-01-02");
  });
});
