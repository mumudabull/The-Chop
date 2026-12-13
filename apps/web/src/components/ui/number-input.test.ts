// File: apps/web/src/components/ui/number-input.test.ts
// Purpose: checks the decimal normalisation behind NumberInput: digits and one point only, grouping commas
// removed, a cap on decimals, and rejected input reported as null so the previous value stays.

import { describe, expect, it } from "vitest";
import { normaliseDecimalInput } from "./number-input";

describe("normaliseDecimalInput", () => {
  it("accepts plain and partially typed decimals", () => {
    expect(normaliseDecimalInput("1000", 2)).toBe("1000");
    expect(normaliseDecimalInput("10.", 2)).toBe("10.");
    expect(normaliseDecimalInput("10.25", 2)).toBe("10.25");
    expect(normaliseDecimalInput("", 2)).toBe("");
  });

  it("normalises grouping commas and a leading point", () => {
    expect(normaliseDecimalInput("1,000.5", 2)).toBe("1000.5");
    expect(normaliseDecimalInput(".5", 2)).toBe("0.5");
  });

  it("rejects letters, signs, a second point and extra decimals", () => {
    expect(normaliseDecimalInput("1e5", 2)).toBeNull();
    expect(normaliseDecimalInput("-5", 2)).toBeNull();
    expect(normaliseDecimalInput("1.2.3", 2)).toBeNull();
    expect(normaliseDecimalInput("1.234", 2)).toBeNull();
    expect(normaliseDecimalInput("1.5", 0)).toBeNull();
  });
});
