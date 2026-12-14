// File: apps/web/src/lib/chop-index/chop-grade.test.ts
// Purpose: checks the A to D CHOP grade bands sit on the 61.8 / 50 / 38.2 lines and cover 0 to 100.

import { describe, expect, it } from "vitest";
import { CHOP_GRADE_DEFINITIONS, getChopGradeDefinition, gradeForChopScore } from "./chop-grade";

describe("gradeForChopScore", () => {
  it.each([
    [100, "A"],
    [61.8, "A"],
    [61.79, "B"],
    [50, "B"],
    [49.99, "C"],
    [38.2, "C"],
    [38.19, "D"],
    [0, "D"],
  ])("grades %d as %s", (score, expectedLetter) => {
    expect(gradeForChopScore(score).letter).toBe(expectedLetter);
  });

  it.each([-0.01, 100.01, Number.NaN, Number.POSITIVE_INFINITY])("refuses %d", (score) => {
    expect(() => gradeForChopScore(score)).toThrow(RangeError);
  });
});

describe("CHOP_GRADE_DEFINITIONS", () => {
  it("runs from A to D in contiguous bands that cover 0 to 100", () => {
    expect(CHOP_GRADE_DEFINITIONS.map((grade) => grade.letter)).toEqual(["A", "B", "C", "D"]);
    expect(CHOP_GRADE_DEFINITIONS[0]?.maximumScore).toBe(100);
    expect(CHOP_GRADE_DEFINITIONS.at(-1)?.minimumScore).toBe(0);
    for (let gradeIndex = 1; gradeIndex < CHOP_GRADE_DEFINITIONS.length; gradeIndex += 1) {
      expect(CHOP_GRADE_DEFINITIONS[gradeIndex]?.maximumScore).toBe(
        CHOP_GRADE_DEFINITIONS[gradeIndex - 1]?.minimumScore,
      );
    }
  });

  it("never uses quality or signal words in grade copy", () => {
    const forbiddenWords = /\b(good|bad|strong|weak|buy|sell|long|short|signal|best|worst)\b/i;
    for (const grade of CHOP_GRADE_DEFINITIONS) {
      expect(grade.name).not.toMatch(forbiddenWords);
      expect(grade.description).not.toMatch(forbiddenWords);
    }
  });

  it("looks up a grade by letter", () => {
    expect(getChopGradeDefinition("C").name).toBe("Mixed");
  });
});
