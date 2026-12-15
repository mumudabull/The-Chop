// File: apps/chop-api/src/trading/order-units.test.ts
// Purpose: proves the order unit conversions are exact: decimal text to µUSD (1e6) and oracle scale (1e9) with half-up
// rounding past the kept digits, computed numbers that carry binary representation error, and the refusals for
// malformed text and values too large for a safe integer.

import { describe, expect, it } from "vitest";
import {
  MICRO_DECIMALS,
  ORACLE_DECIMALS,
  UnitConversionError,
  decimalTextToNumber,
  decimalTextToScaledInteger,
  isDecimalText,
  numberToScaledInteger,
} from "./order-units.js";

describe("decimalTextToScaledInteger", () => {
  it.each([
    ["1", MICRO_DECIMALS, 1_000_000],
    ["0.1", MICRO_DECIMALS, 100_000],
    ["64.94", MICRO_DECIMALS, 64_940_000],
    ["10.0000005", MICRO_DECIMALS, 10_000_001],
    ["10.0000004", MICRO_DECIMALS, 10_000_000],
    ["64.94", ORACLE_DECIMALS, 64_940_000_000],
    ["47959.5", ORACLE_DECIMALS, 47_959_500_000_000],
    ["0.000000001", ORACLE_DECIMALS, 1],
    ["007.5", MICRO_DECIMALS, 7_500_000],
  ])("converts %s at %i decimals to %i", (text, decimals, expected) => {
    expect(decimalTextToScaledInteger(text, decimals)).toBe(expected);
  });

  it.each(["", "-1", "1e3", "1.2.3", " 1", "1,000", "abc", ".5"])("refuses %j", (text) => {
    expect(() => decimalTextToScaledInteger(text, MICRO_DECIMALS)).toThrow(UnitConversionError);
  });

  it("refuses a value beyond the safe integer range instead of losing precision", () => {
    expect(() => decimalTextToScaledInteger("9999999999", ORACLE_DECIMALS)).toThrow(
      UnitConversionError,
    );
  });
});

describe("numberToScaledInteger", () => {
  it("absorbs binary representation error in computed amounts", () => {
    // 0.1 * 3 is 0.30000000000000004 in binary floating point.
    expect(numberToScaledInteger(0.1 * 3, MICRO_DECIMALS)).toBe(300_000);
    expect(numberToScaledInteger(10.5 * 25, MICRO_DECIMALS)).toBe(262_500_000);
    expect(numberToScaledInteger(64.94, ORACLE_DECIMALS)).toBe(64_940_000_000);
  });

  it("refuses negative and non-finite numbers", () => {
    expect(() => numberToScaledInteger(-1, MICRO_DECIMALS)).toThrow(UnitConversionError);
    expect(() => numberToScaledInteger(Number.NaN, MICRO_DECIMALS)).toThrow(UnitConversionError);
    expect(() => numberToScaledInteger(Infinity, MICRO_DECIMALS)).toThrow(UnitConversionError);
  });
});

describe("decimal text helpers", () => {
  it("recognises plain decimals only", () => {
    expect(isDecimalText("12.5")).toBe(true);
    expect(isDecimalText("12.")).toBe(false);
    expect(decimalTextToNumber("12.5")).toBe(12.5);
    expect(() => decimalTextToNumber("12,5")).toThrow(UnitConversionError);
  });
});
