// File: apps/web/src/lib/number-format.test.ts
// Purpose: locks the on-screen number formats (passdown 2.3): grouping, fixed price precision, explicit
// signs on signed values, ASCII minus, and direction that matches the rounded, visible value.

import { describe, expect, it } from "vitest";
import {
  formatNumber,
  formatPercent,
  formatPrice,
  formatSignedNumber,
  formatUsdcBaseUnits,
  formatUsdcBaseUnitsCompact,
  getSignDirection,
} from "./number-format";

describe("formatNumber", () => {
  it("groups thousands and respects fraction digit bounds", () => {
    expect(formatNumber(2000)).toBe("2,000");
    expect(formatNumber(1234.5, 0, 2)).toBe("1,234.5");
    expect(formatNumber(1234.5, 2)).toBe("1,234.50");
  });

  it("rejects non-finite values and invalid digit ranges", () => {
    expect(() => formatNumber(Number.NaN)).toThrow(RangeError);
    expect(() => formatNumber(1, 3, 2)).toThrow(RangeError);
    expect(() => formatNumber(1, -1)).toThrow(RangeError);
  });
});

describe("formatPrice", () => {
  it("uses the market's fixed precision", () => {
    expect(formatPrice(64210.5, 1)).toBe("64,210.5");
    expect(formatPrice(182.3, 2)).toBe("182.30");
    expect(formatPrice(-3.5, 2)).toBe("-3.50");
  });
});

describe("formatPercent", () => {
  it("formats percent points with optional sign", () => {
    expect(formatPercent(1.2, 1)).toBe("1.2%");
    expect(formatPercent(1.2, 2, true)).toBe("+1.20%");
    expect(formatPercent(-9.02, 2, true)).toBe("-9.02%");
    expect(formatPercent(-9.02, 2)).toBe("-9.02%");
  });

  it("drops the sign when the value rounds to zero", () => {
    expect(formatPercent(0, 2, true)).toBe("0.00%");
    expect(formatPercent(-0.001, 2, true)).toBe("0.00%");
    expect(formatPercent(0.004, 3, true)).toBe("+0.004%");
  });
});

describe("formatSignedNumber and getSignDirection", () => {
  it("always signs non-zero values with an ASCII sign", () => {
    expect(formatSignedNumber(12.4, 2)).toBe("+12.40");
    expect(formatSignedNumber(-8.15, 2)).toBe("-8.15");
    expect(formatSignedNumber(-1234.5, 2)).toBe("-1,234.50");
  });

  it("treats values that round to zero as flat, matching what is shown", () => {
    expect(formatSignedNumber(-0.001, 2)).toBe("0.00");
    expect(getSignDirection(-0.001, 2)).toBe("flat");
    expect(getSignDirection(0.005, 2)).toBe("gain");
    expect(getSignDirection(-0.006, 2)).toBe("loss");
  });
});

describe("formatUsdcBaseUnits", () => {
  it("formats 6-decimal base units as USDC with two decimals, rounding down to the cent", () => {
    expect(formatUsdcBaseUnits(0)).toBe("0.00");
    expect(formatUsdcBaseUnits(2_500_000)).toBe("2.50");
    expect(formatUsdcBaseUnits(999_999)).toBe("0.99");
    expect(formatUsdcBaseUnits(1_234_567_890_000)).toBe("1,234,567.89");
  });

  it("refuses negative, fractional and unsafe amounts", () => {
    expect(() => formatUsdcBaseUnits(-1)).toThrow(RangeError);
    expect(() => formatUsdcBaseUnits(1.5)).toThrow(RangeError);
    expect(() => formatUsdcBaseUnits(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
  });
});

describe("formatUsdcBaseUnitsCompact", () => {
  it("shows the full amount with cents below 100,000 USDC", () => {
    expect(formatUsdcBaseUnitsCompact(0)).toBe("0.00");
    expect(formatUsdcBaseUnitsCompact(999_999)).toBe("0.99");
    expect(formatUsdcBaseUnitsCompact(99_999_999_999)).toBe("99,999.99");
  });

  it("rounds down to a tenth of a thousand or a million above that", () => {
    expect(formatUsdcBaseUnitsCompact(100_000_000_000)).toBe("100.0K");
    expect(formatUsdcBaseUnitsCompact(123_499_999_999)).toBe("123.4K");
    expect(formatUsdcBaseUnitsCompact(999_999_999_999)).toBe("999.9K");
    expect(formatUsdcBaseUnitsCompact(1_000_000_000_000)).toBe("1.0M");
    expect(formatUsdcBaseUnitsCompact(100_000_000_000_000)).toBe("100.0M");
    expect(formatUsdcBaseUnitsCompact(1_234_567_890_000_000)).toBe("1,234.5M");
  });

  it("refuses values that are not whole, non-negative base units", () => {
    expect(() => formatUsdcBaseUnitsCompact(-1)).toThrow(RangeError);
    expect(() => formatUsdcBaseUnitsCompact(1.5)).toThrow(RangeError);
  });
});
