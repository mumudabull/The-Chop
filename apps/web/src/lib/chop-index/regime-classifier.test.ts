// File: apps/web/src/lib/chop-index/regime-classifier.test.ts
// Purpose: checks the regime rules from plan section 1: Snibbu entry at 61.8 and exit below 50, Mumu and
// Bobo by 14-day direction, one-day Dodo shocks at three times the normal swing, and streak resets.

import { describe, expect, it } from "vitest";
import { classifyDailyRegimes, nextSnibbuRangeState } from "./regime-classifier";
import {
  candlesFromCloses,
  dayStartAt,
  sidewaysCandles,
  straightLineCandles,
} from "./test-support/candle-builders";

describe("nextSnibbuRangeState", () => {
  it.each([
    [false, 61.8, true],
    [false, 61.79, false],
    [true, 55, true],
    [true, 50, true],
    [true, 49.99, false],
    [false, 55, false],
    [true, null, true],
    [false, null, false],
  ] as const)(
    "from in-range=%s with score %s stays or moves to %s",
    (isInRange, score, expected) => {
      expect(nextSnibbuRangeState(isInRange, score)).toBe(expected);
    },
  );
});

describe("classifyDailyRegimes", () => {
  it("labels a fully sideways market Snibbu and counts the streak", () => {
    const classifiedDays = classifyDailyRegimes(sidewaysCandles(30));
    expect(classifiedDays).toHaveLength(16);
    expect(classifiedDays.every((classifiedDay) => classifiedDay.regime === "snibbu")).toBe(true);
    const latestDay = classifiedDays.at(-1);
    expect(latestDay?.streakDays).toBe(16);
    expect(latestDay?.streakReachesHistoryStart).toBe(true);
    expect(latestDay?.dayStartUnixSeconds).toBe(dayStartAt(29));
  });

  it("labels a steady climb Mumu and a steady fall Bobo", () => {
    const risingDays = classifyDailyRegimes(straightLineCandles(20, 1));
    expect(risingDays.every((classifiedDay) => classifiedDay.regime === "mumu")).toBe(true);
    expect(risingDays.at(-1)?.fourteenDayMovePercent).toBeCloseTo(((119 - 105) / 105) * 100, 10);

    const fallingDays = classifyDailyRegimes(straightLineCandles(20, -1));
    expect(fallingDays.every((classifiedDay) => classifiedDay.regime === "bobo")).toBe(true);
  });

  it("marks a three-times-normal move as a one-day Dodo and restarts the streak after it", () => {
    const closes = Array.from({ length: 30 }, (_unused, dayIndex) => 100 + dayIndex);
    closes.push(135, 136, 137); // day 30 jumps 6 against a normal swing of 1
    const classifiedDays = classifyDailyRegimes(candlesFromCloses(closes));
    const regimesByDay = new Map(
      classifiedDays.map((classifiedDay) => [classifiedDay.dayStartUnixSeconds, classifiedDay]),
    );
    expect(regimesByDay.get(dayStartAt(29))?.regime).toBe("mumu");
    expect(regimesByDay.get(dayStartAt(29))?.streakDays).toBe(16);
    expect(regimesByDay.get(dayStartAt(30))?.regime).toBe("dodo");
    expect(regimesByDay.get(dayStartAt(30))?.streakDays).toBe(1);
    expect(regimesByDay.get(dayStartAt(31))?.regime).toBe("mumu");
    expect(regimesByDay.get(dayStartAt(31))?.streakDays).toBe(1);
    expect(regimesByDay.get(dayStartAt(31))?.streakReachesHistoryStart).toBe(false);
    expect(regimesByDay.get(dayStartAt(32))?.streakDays).toBe(2);
  });

  it("does not call a move just under three times the normal swing a Dodo day", () => {
    const closes = Array.from({ length: 30 }, (_unused, dayIndex) => 100 + dayIndex);
    closes.push(131.99);
    const latestDay = classifyDailyRegimes(candlesFromCloses(closes)).at(-1);
    expect(latestDay?.regime).toBe("mumu");
  });

  it("keeps the previous direction when the close is unchanged over 14 days", () => {
    // Falls for 20 days, then returns exactly to the close 14 days earlier on the last day.
    const closes = Array.from({ length: 20 }, (_unused, dayIndex) => 200 - dayIndex);
    closes.push(closes[closes.length - 14] ?? 0);
    const classifiedDays = classifyDailyRegimes(candlesFromCloses(closes, 0.5));
    const latestDay = classifiedDays.at(-1);
    expect(latestDay?.fourteenDayMovePercent).toBe(0);
    expect(latestDay?.regime === "bobo" || latestDay?.regime === "dodo").toBe(true);
  });

  it("returns nothing until there is a full window", () => {
    expect(classifyDailyRegimes(sidewaysCandles(14))).toEqual([]);
  });
});
