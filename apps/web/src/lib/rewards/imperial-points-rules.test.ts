// File: apps/web/src/lib/rewards/imperial-points-rules.test.ts
// Purpose: keeps the quoted Imperial rank ladder well formed (ascending thresholds and boosts, starting at zero)
// and checks the boost label format used on the Rewards screen.

import { describe, expect, it } from "vitest";
import { formatBoostMultiplier, IMPERIAL_RANKS } from "./imperial-points-rules";

describe("Imperial rank ladder", () => {
  it("starts at Freeman with no points and no boost, and ends at Emperor", () => {
    expect(IMPERIAL_RANKS[0]).toEqual({
      name: "Freeman",
      seasonPointsThreshold: 0,
      boostMultiplier: 0,
    });
    expect(IMPERIAL_RANKS.at(-1)?.name).toBe("Emperor");
    expect(IMPERIAL_RANKS).toHaveLength(7);
  });

  it("rises strictly in both threshold and boost", () => {
    for (let rankIndex = 1; rankIndex < IMPERIAL_RANKS.length; rankIndex += 1) {
      const previousRank = IMPERIAL_RANKS[rankIndex - 1];
      const currentRank = IMPERIAL_RANKS[rankIndex];
      expect(currentRank?.seasonPointsThreshold).toBeGreaterThan(
        previousRank?.seasonPointsThreshold ?? 0,
      );
      expect(currentRank?.boostMultiplier).toBeGreaterThan(previousRank?.boostMultiplier ?? 0);
    }
  });
});

describe("formatBoostMultiplier", () => {
  it("writes two decimals with a plus sign and an x", () => {
    expect(formatBoostMultiplier(0.05)).toBe("+0.05x");
    expect(formatBoostMultiplier(1)).toBe("+1.00x");
  });

  it("refuses negative and non-finite boosts", () => {
    expect(() => formatBoostMultiplier(-0.1)).toThrow(RangeError);
    expect(() => formatBoostMultiplier(Number.NaN)).toThrow(RangeError);
  });
});
