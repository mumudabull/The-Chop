// File: apps/web/src/components/chop-grade/grade.test.ts
// Purpose: locks the CHOP grade scale: band edges, Snibbu hysteresis, shock days, streak resets, and the
// Choppiness Index on a flat range and on a straight move.

import { describe, expect, it } from "vitest";
import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE } from "@/lib/regimes";
import {
  CHOP_GRADE_EXAMPLE_SCORE,
  CHOP_PERIOD,
  ChopGradeInputError,
  LOCKED_CRAB_SCORE,
  SHOCK_MULTIPLE,
  TREND_SCORE,
  bandForScore,
  bandRangeLabel,
  CHOP_BANDS,
  classifyChopDay,
  gradeMarkCandles,
  roundChopScore,
  type MarkCandle,
} from "./grade";

const DAY_MS = 86_400_000;

function candles(closes: readonly number[], range = 0): MarkCandle[] {
  return closes.map((close, index) => ({
    timeMs: index * DAY_MS,
    high: close + range,
    low: close - range,
    close,
  }));
}

describe("roundChopScore and bands", () => {
  it("clamps and rounds to one decimal", () => {
    expect(roundChopScore(61.75)).toBe(61.8);
    expect(roundChopScore(100.4)).toBe(100);
    expect(roundChopScore(-4)).toBe(0);
  });

  it("rejects a non-finite score", () => {
    expect(() => roundChopScore(Number.NaN)).toThrow(ChopGradeInputError);
  });

  it("maps the published edges", () => {
    expect(bandForScore(100).letter).toBe("A");
    expect(bandForScore(LOCKED_CRAB_SCORE).letter).toBe("A");
    expect(bandForScore(LOCKED_CRAB_SCORE - 0.1).letter).toBe("B");
    expect(bandForScore(SNIBBU_ENTRY_SCORE).letter).toBe("B");
    expect(bandForScore(SNIBBU_ENTRY_SCORE - 0.1).letter).toBe("C");
    expect(bandForScore(SNIBBU_EXIT_SCORE).letter).toBe("C");
    expect(bandForScore(SNIBBU_EXIT_SCORE - 0.1).letter).toBe("D");
    expect(bandForScore(TREND_SCORE).letter).toBe("D");
    expect(bandForScore(TREND_SCORE - 0.1).letter).toBe("E");
    expect(bandForScore(0).tierName).toBe("Trending");
  });

  it("describes the example score as letter B, Crab range", () => {
    const band = bandForScore(CHOP_GRADE_EXAMPLE_SCORE);
    expect(band.letter).toBe("B");
    expect(band.tierName).toBe("Crab range");
    expect(CHOP_GRADE_EXAMPLE_SCORE).toBeGreaterThanOrEqual(SNIBBU_ENTRY_SCORE);
  });

  it("writes band spans that do not share an edge", () => {
    const top = CHOP_BANDS[0];
    const crab = CHOP_BANDS[1];
    const trending = CHOP_BANDS[4];
    if (top === undefined || crab === undefined || trending === undefined) {
      throw new Error("expected five CHOP bands");
    }
    expect(bandRangeLabel(top, null)).toBe("80 to 100");
    expect(bandRangeLabel(crab, LOCKED_CRAB_SCORE)).toBe("61.8 up to 80");
    expect(bandRangeLabel(trending, TREND_SCORE)).toBe("0 up to 38.2");
  });
});

describe("classifyChopDay", () => {
  it("enters Snibbu at 61.8 and holds until the score falls below 50", () => {
    expect(
      classifyChopDay({ score: 61.8, direction: "down", inCrabRange: false, isShock: false }),
    ).toMatchObject({ letter: "B", tierName: "Crab range", regime: "snibbu" });

    expect(
      classifyChopDay({ score: 55, direction: "up", inCrabRange: false, isShock: false }),
    ).toMatchObject({ letter: "C", tierName: "Drift", regime: "mumu" });

    expect(
      classifyChopDay({ score: 55, direction: "down", inCrabRange: true, isShock: false }),
    ).toMatchObject({ letter: "C", tierName: "Soft range", regime: "snibbu" });

    expect(
      classifyChopDay({ score: 50, direction: "flat", inCrabRange: true, isShock: false }).regime,
    ).toBe("snibbu");

    expect(
      classifyChopDay({ score: 49.9, direction: "down", inCrabRange: true, isShock: false }),
    ).toMatchObject({ letter: "D", tierName: "Turning", regime: "bobo" });
  });

  it("splits a non-range window by the 14-day direction, with flat as Bobo", () => {
    expect(
      classifyChopDay({ score: 20, direction: "up", inCrabRange: false, isShock: false }).regime,
    ).toBe("mumu");
    expect(
      classifyChopDay({ score: 20, direction: "down", inCrabRange: false, isShock: false }).regime,
    ).toBe("bobo");
    expect(
      classifyChopDay({ score: 20, direction: "flat", inCrabRange: false, isShock: false }).regime,
    ).toBe("bobo");
  });

  it("lets a shock day replace the regime for that day without erasing the score", () => {
    expect(
      classifyChopDay({ score: 90, direction: "up", inCrabRange: true, isShock: true }),
    ).toMatchObject({ score: 90, letter: "S", tierName: "Shock day", regime: "dodo" });
  });
});

describe("gradeMarkCandles", () => {
  it("scores a market that fills the same range every day at 100, letter A, Snibbu", () => {
    const series = Array.from({ length: 20 }, (_, index) => ({
      timeMs: index * DAY_MS,
      high: 110,
      low: 90,
      close: 100,
    }));
    const grade = gradeMarkCandles(series);
    expect(grade).toMatchObject({
      score: 100,
      letter: "A",
      tierName: "Locked crab",
      regime: "snibbu",
      direction: "flat",
      streakDays: 20 - (CHOP_PERIOD + 1),
    });
  });

  it("scores a straight climb as a low trending Mumu grade", () => {
    const grade = gradeMarkCandles(candles(Array.from({ length: 30 }, (_, index) => 50 + index)));
    expect(grade).not.toBeNull();
    expect(grade?.score).toBeLessThan(TREND_SCORE);
    expect(grade).toMatchObject({
      letter: "E",
      tierName: "Trending",
      regime: "mumu",
      direction: "up",
    });
  });

  it("scores a straight decline as Bobo", () => {
    const grade = gradeMarkCandles(candles(Array.from({ length: 30 }, (_, index) => 80 - index)));
    expect(grade).toMatchObject({ regime: "bobo", direction: "down", letter: "E" });
  });

  it("marks a jump after a flat stretch as Dodo and resets the next day's streak", () => {
    const flat = candles(Array.from({ length: 20 }, () => 100));
    const jump = gradeMarkCandles([
      ...flat,
      { timeMs: 20 * DAY_MS, high: 160, low: 100, close: 150 },
    ]);
    expect(jump).toMatchObject({ letter: "S", regime: "dodo", streakDays: 1 });

    const after = gradeMarkCandles([
      ...flat,
      { timeMs: 20 * DAY_MS, high: 160, low: 100, close: 150 },
      { timeMs: 21 * DAY_MS, high: 150, low: 150, close: 150 },
    ]);
    expect(after?.regime).not.toBe("dodo");
    expect(after?.streakDays).toBe(1);
  });

  it("keeps a Snibbu range open through a one-day Dodo label", () => {
    const range = Array.from({ length: 20 }, (_, index) => ({
      timeMs: index * DAY_MS,
      high: 110,
      low: 90,
      close: 100,
    }));
    const shock = {
      timeMs: 20 * DAY_MS,
      high: 165,
      low: 100,
      close: 165,
    };
    const afterShock = {
      timeMs: 21 * DAY_MS,
      high: 165,
      low: 165,
      close: 165,
    };
    expect(gradeMarkCandles([...range, shock])).toMatchObject({
      regime: "dodo",
      letter: "S",
      streakDays: 1,
    });
    expect(gradeMarkCandles([...range, shock, afterShock])).toMatchObject({
      regime: "snibbu",
      letter: "C",
      tierName: "Soft range",
      streakDays: 1,
    });
  });

  it("keeps each Dodo day at streak 1, including two in a row", () => {
    const flat = candles(Array.from({ length: 20 }, () => 100));
    const grade = gradeMarkCandles([
      ...flat,
      { timeMs: 20 * DAY_MS, high: 140, low: 100, close: 130 },
      { timeMs: 21 * DAY_MS, high: 180, low: 130, close: 170 },
    ]);
    expect(grade).toMatchObject({ letter: "S", regime: "dodo", streakDays: 1 });
    expect(SHOCK_MULTIPLE).toBe(3);
  });

  it("returns null until there are enough days, and rejects bad candles", () => {
    expect(gradeMarkCandles(candles(Array.from({ length: CHOP_PERIOD + 1 }, () => 10)))).toBeNull();
    expect(() =>
      gradeMarkCandles([
        { timeMs: 2, high: 2, low: 1, close: 1.5 },
        { timeMs: 1, high: 2, low: 1, close: 1.5 },
      ]),
    ).toThrow(ChopGradeInputError);
    expect(() => gradeMarkCandles([{ timeMs: 0, high: 1, low: 2, close: 1.5 }])).toThrow(
      ChopGradeInputError,
    );
  });
});
