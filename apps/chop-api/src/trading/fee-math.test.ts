// File: apps/chop-api/src/trading/fee-math.test.ts
// Purpose: checks the FeeBlock and LiquidationBlock arithmetic: Imperial's fee and The Chop's builder fee as separate
// cent amounts that add up to the total, the round trip break-even move, behaviour with no builder code, and the
// liquidation distance for longs and shorts.

import { describe, expect, it } from "vitest";
import {
  computeFeeBreakdown,
  feeForNotional,
  liquidationDistancePercent,
  positionSizeUsd,
  roundToCents,
} from "./fee-math.js";

describe("computeFeeBreakdown", () => {
  it("splits a 2,000 USD fill into Imperial's 1 bp and The Chop's 2 bps", () => {
    const fees = computeFeeBreakdown({ notionalUsd: 2_000, imperialFeeBps: 1, builderFeeBps: 2 });
    expect(fees.imperialFeeUsd).toBe(0.2);
    expect(fees.builderFeeUsd).toBe(0.4);
    expect(fees.totalFeeUsd).toBe(0.6);
    expect(fees.roundTripFeeBps).toBe(6);
    expect(fees.breakEvenMovePercent).toBeCloseTo(0.06, 12);
  });

  it("shows no builder fee and halves the round trip when no code is active", () => {
    const fees = computeFeeBreakdown({
      notionalUsd: 2_000,
      imperialFeeBps: 1,
      builderFeeBps: null,
    });
    expect(fees.builderFeeUsd).toBeNull();
    expect(fees.totalFeeUsd).toBe(0.2);
    expect(fees.roundTripFeeBps).toBe(2);
  });

  it("keeps the two fee lines adding up to the total after rounding", () => {
    for (const notionalUsd of [10, 99.99, 1_234.56, 7_777.77, 250_000]) {
      const fees = computeFeeBreakdown({ notionalUsd, imperialFeeBps: 1, builderFeeBps: 2 });
      expect(roundToCents(fees.imperialFeeUsd + (fees.builderFeeUsd ?? 0))).toBe(fees.totalFeeUsd);
    }
  });
});

describe("fee helpers", () => {
  it("derives size and fees", () => {
    expect(positionSizeUsd(100, 25)).toBe(2_500);
    expect(feeForNotional(10_000, 1)).toBe(1);
    expect(roundToCents(0.005)).toBe(0.01);
    expect(roundToCents(-0.005)).toBe(-0.01);
  });
});

describe("liquidationDistancePercent", () => {
  it("measures a long's distance below entry and a short's above", () => {
    expect(liquidationDistancePercent("long", 100, 90)).toBeCloseTo(10, 12);
    expect(liquidationDistancePercent("short", 100, 110)).toBeCloseTo(10, 12);
  });

  it("returns null when a price is missing", () => {
    expect(liquidationDistancePercent("long", 0, 90)).toBeNull();
    expect(liquidationDistancePercent("long", 100, 0)).toBeNull();
  });
});
