// File: apps/web/src/lib/chop-index/choppiness-index.test.ts
// Purpose: checks the Choppiness Index against values worked out by hand from its definition, so the
// score matches what a charting platform's CHOP(14) shows.

import { describe, expect, it } from "vitest";
import {
  averageTrueRangeBefore,
  computeChoppinessAt,
  computeChoppinessSeries,
  trueRangeAt,
} from "./choppiness-index";
import {
  candlesFromCloses,
  sidewaysCandles,
  straightLineCandles,
} from "./test-support/candle-builders";

describe("trueRangeAt", () => {
  it("extends the day's range to the previous close when price gaps", () => {
    const candles = [
      { dayStartUnixSeconds: 0, open: 100, high: 100, low: 100, close: 100 },
      { dayStartUnixSeconds: 86_400, open: 110, high: 112, low: 108, close: 111 },
    ];
    // max(112, 100) - min(108, 100) = 12
    expect(trueRangeAt(candles, 1)).toBe(12);
  });

  it("refuses the first candle, which has no previous close", () => {
    expect(() => trueRangeAt(sidewaysCandles(3), 0)).toThrow(RangeError);
  });
});

describe("computeChoppinessAt", () => {
  it("scores a market that covers its whole range every day at 100", () => {
    // Each true range is 2, the sum is 28, the window range is 2: log10(14) / log10(14) = 1.
    const reading = computeChoppinessAt(sidewaysCandles(15), 14);
    expect(reading.score).toBeCloseTo(100, 10);
  });

  it("scores a straight line close to 0", () => {
    // 14 true ranges of 1 each over a window range of 13: 100 * log10(14 / 13) / log10(14) = 2.8081...
    const reading = computeChoppinessAt(straightLineCandles(15, 1), 14);
    expect(reading.score).toBeCloseTo((100 * Math.log10(14 / 13)) / Math.log10(14), 10);
    expect(reading.score).toBeCloseTo(2.808, 3);
  });

  it("returns a null score when the window has no range at all", () => {
    expect(computeChoppinessAt(straightLineCandles(15, 0), 14).score).toBeNull();
  });

  it("needs a full window plus the day before it", () => {
    expect(() => computeChoppinessAt(sidewaysCandles(14), 13)).toThrow(RangeError);
  });

  it("matches a hand-computed zig-zag window", () => {
    // Closes alternate 100, 104 with no extra intraday range: every true range is 4, the window range is 4.
    const closes = Array.from({ length: 15 }, (_unused, dayIndex) =>
      dayIndex % 2 === 0 ? 100 : 104,
    );
    const reading = computeChoppinessAt(candlesFromCloses(closes), 14);
    expect(reading.score).toBeCloseTo(100, 10);
  });
});

describe("computeChoppinessSeries", () => {
  it("produces one reading per candle from the 15th on", () => {
    expect(computeChoppinessSeries(sidewaysCandles(20))).toHaveLength(6);
  });
});

describe("averageTrueRangeBefore", () => {
  it("averages the 14 true ranges before the day and excludes the day itself", () => {
    const candles = sidewaysCandles(16);
    expect(averageTrueRangeBefore(candles, 15)).toBe(2);
    expect(averageTrueRangeBefore(candles, 14)).toBeNull();
  });
});
