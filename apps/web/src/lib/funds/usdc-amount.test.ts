// File: apps/web/src/lib/funds/usdc-amount.test.ts
// Purpose: unit tests for the exact USDC amount conversions used by deposit and withdraw (T5): typed text to base
// units without floating point, base units back to field text and display text, and the round-down shortcuts.

import { describe, expect, it } from "vitest";
import {
  baseUnitsToInputText,
  baseUnitsToUsdc,
  formatUsdcAmount,
  parseUsdcToBaseUnits,
  shareOfBaseUnits,
} from "./usdc-amount";

describe("parseUsdcToBaseUnits", () => {
  it("converts whole and fractional amounts exactly", () => {
    expect(parseUsdcToBaseUnits("250")).toBe(250_000_000);
    expect(parseUsdcToBaseUnits("250.5")).toBe(250_500_000);
    expect(parseUsdcToBaseUnits("0.1")).toBe(100_000);
    expect(parseUsdcToBaseUnits(".75")).toBe(750_000);
    expect(parseUsdcToBaseUnits("1.")).toBe(1_000_000);
    expect(parseUsdcToBaseUnits("0.000001")).toBe(1);
    expect(parseUsdcToBaseUnits("  12.34  ")).toBe(12_340_000);
    expect(parseUsdcToBaseUnits("0007")).toBe(7_000_000);
  });

  it("avoids floating point error where Number would drift", () => {
    // 0.1 + 0.2 style drift: 1.005 * 1e6 is 1004999.9999999999 in floating point.
    expect(parseUsdcToBaseUnits("1.005")).toBe(1_005_000);
    expect(parseUsdcToBaseUnits("4.35")).toBe(4_350_000);
  });

  it("returns zero for zero amounts so the caller can say why it cannot be sent", () => {
    expect(parseUsdcToBaseUnits("0")).toBe(0);
    expect(parseUsdcToBaseUnits("0.000000")).toBe(0);
  });

  it("rejects text that is not a plain decimal amount", () => {
    for (const text of [
      "",
      " ",
      ".",
      "-1",
      "+1",
      "1e3",
      "1,000",
      "1.2.3",
      "abc",
      "0x10",
      "1 000",
      "Infinity",
    ]) {
      expect(parseUsdcToBaseUnits(text), text).toBeNull();
    }
  });

  it("rejects more than six decimals rather than rounding them away", () => {
    expect(parseUsdcToBaseUnits("0.0000001")).toBeNull();
    expect(parseUsdcToBaseUnits("1.1234567")).toBeNull();
  });

  it("rejects amounts too large to hold exactly", () => {
    expect(parseUsdcToBaseUnits("9007199254.740991")).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseUsdcToBaseUnits("9007199254.740992")).toBeNull();
    expect(parseUsdcToBaseUnits("100000000000")).toBeNull();
  });
});

describe("baseUnitsToInputText", () => {
  it("writes plain text that parses back to the same base units", () => {
    for (const baseUnits of [
      0, 1, 10, 100_000, 1_000_000, 250_500_000, 1_204_550_000, 123_456_789,
    ]) {
      const text = baseUnitsToInputText(baseUnits);
      expect(text).not.toMatch(/,|\.$|\.\d*0$/);
      expect(parseUsdcToBaseUnits(text)).toBe(baseUnits);
    }
    expect(baseUnitsToInputText(250_500_000)).toBe("250.5");
    expect(baseUnitsToInputText(1)).toBe("0.000001");
    expect(baseUnitsToInputText(7_000_000)).toBe("7");
  });

  it("refuses negative and fractional base units", () => {
    expect(() => baseUnitsToInputText(-1)).toThrow(RangeError);
    expect(() => baseUnitsToInputText(1.5)).toThrow(RangeError);
  });
});

describe("formatUsdcAmount", () => {
  it("groups thousands, keeps at least two decimals and never hides a chosen digit", () => {
    expect(formatUsdcAmount(1_204_550_000)).toBe("1,204.55");
    expect(formatUsdcAmount(1)).toBe("0.000001");
    expect(formatUsdcAmount(5_000_000)).toBe("5.00");
    expect(formatUsdcAmount(5_100_000)).toBe("5.10");
    expect(formatUsdcAmount(1_234_567_891)).toBe("1,234.567891");
  });
});

describe("shareOfBaseUnits", () => {
  it("rounds down so a shortcut never asks for more than is there", () => {
    expect(shareOfBaseUnits(1, 25)).toBe(0);
    expect(shareOfBaseUnits(3, 50)).toBe(1);
    expect(shareOfBaseUnits(1_000_003, 25)).toBe(250_000);
    expect(shareOfBaseUnits(1_000_003, 100)).toBe(1_000_003);
  });
});

describe("baseUnitsToUsdc", () => {
  it("converts to whole USDC for magnitude comparisons", () => {
    expect(baseUnitsToUsdc(2_500_000)).toBe(2.5);
  });
});
