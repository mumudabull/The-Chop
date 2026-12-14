// File: apps/web/src/components/chop-grade/load-chop-grades.test.ts
// Purpose: the grade source stays empty until T8, and ranking is by score rather than by symbol order.

import { describe, expect, it } from "vitest";
import { CHOP_GRADE_BOARD_SYMBOLS } from "./grade";
import {
  describeChopGradeGap,
  loadChopGrades,
  loadMarketGrade,
  rankChopReadings,
  type ChopGradeReading,
} from "./load-chop-grades";

function reading(symbol: string, score: number): ChopGradeReading {
  return {
    symbol,
    score,
    letter: "B",
    tierName: "Crab range",
    regime: "snibbu",
    streakDays: 1,
  };
}

describe("loadChopGrades", () => {
  it("reports that grades are not connected and includes no score", () => {
    const result = loadChopGrades();
    expect(result).toEqual({ status: "unavailable", reason: "not_connected" });
    expect(JSON.stringify(result)).not.toMatch(/[0-9]/);
  });

  it("does not invent a grade for a single market", () => {
    expect(loadMarketGrade("BTC")).toEqual({ status: "unavailable", reason: "not_connected" });
    expect(describeChopGradeGap("not_connected")).toBe("CHOP data connects when the API is live.");
  });

  it("lists the seven board markets in catalog order", () => {
    expect(CHOP_GRADE_BOARD_SYMBOLS).toEqual(["BTC", "SOL", "ETH", "SPY", "QQQ", "NVDA", "TSLA"]);
  });
});

describe("rankChopReadings", () => {
  it("sorts by score descending, then by symbol", () => {
    const ranked = rankChopReadings([reading("SOL", 40), reading("ETH", 80), reading("BTC", 80)]);
    expect(ranked.map((item) => item.symbol)).toEqual(["BTC", "ETH", "SOL"]);
  });
});
