// File: apps/web/src/components/chop-grade/copy.test.ts
// Purpose: grade copy keeps the required empty-state sentence and never uses an em dash or trade-signal wording.

import { describe, expect, it } from "vitest";
import { CHOP_GRADE_COPY } from "./copy";

function collectStrings(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap(collectStrings);
  }
  return [];
}

/** Whole words that would frame a grade as a trade. "Profit" is allowed only in the denial sentence. */
const TRADE_WORDS = [/\bbuy\b/, /\bsell\b/, /\blong\b/, /\bshort\b/, /\breturns\b/] as const;

describe("CHOP grade copy", () => {
  const strings = collectStrings(CHOP_GRADE_COPY);

  it("uses the empty-state sentence", () => {
    expect(CHOP_GRADE_COPY.connectsWhenLive).toBe("CHOP data connects when the API is live.");
  });

  it("avoids em dashes and trade-signal wording", () => {
    expect(strings.length).toBeGreaterThan(10);
    for (const copyString of strings) {
      expect(copyString).not.toContain("\u2014");
      for (const tradeWord of TRADE_WORDS) {
        expect(copyString.toLowerCase()).not.toMatch(tradeWord);
      }
    }
  });
});
