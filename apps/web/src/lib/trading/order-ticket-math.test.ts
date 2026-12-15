// File: apps/web/src/lib/trading/order-ticket-math.test.ts
// Purpose: unit tests for the ticket's arithmetic: the leverage slider scale (linear to 20x, logarithmic above, never
// past Imperial's maximum), marks, collateral shares, decimal text for chop-api, draft and trigger validation messages,
// the "prices changed" tolerance and slippage parsing.

import { describe, expect, it } from "vitest";
import {
  canonicalDecimalText,
  checkDraft,
  checkTriggerPrice,
  collateralForShare,
  doublingMovePercent,
  doublingPrice,
  formatSlippage,
  hasPriceMovedBeyondTolerance,
  leverageMarks,
  leveragePresets,
  leverageTiers,
  leverageToSliderStep,
  LEVERAGE_SLIDER_STEPS,
  liquidationMoveDescription,
  numberToDecimalText,
  parsePositiveDecimal,
  sliderStepToLeverage,
  slippagePercentTextToBps,
  ticketMaximumLeverage,
  type DraftCheckInput,
} from "./order-ticket-math";

describe("leverage scale", () => {
  it("floors Imperial's maximum to one decimal so the ticket never offers more", () => {
    expect(ticketMaximumLeverage(232.46)).toBe(232.4);
    expect(ticketMaximumLeverage(99)).toBe(99);
    expect(ticketMaximumLeverage(0.5)).toBe(1);
  });

  it("is linear up to a 20x maximum", () => {
    expect(leverageToSliderStep(1, 20)).toBe(0);
    expect(leverageToSliderStep(20, 20)).toBe(LEVERAGE_SLIDER_STEPS);
    expect(leverageToSliderStep(10.5, 20)).toBe(500);
    expect(sliderStepToLeverage(500, 20)).toBe(10.5);
  });

  it("is logarithmic above a 20x maximum, like Imperial's slider", () => {
    const maximum = 100;
    expect(leverageToSliderStep(10, maximum)).toBe(500);
    expect(sliderStepToLeverage(500, maximum)).toBe(10);
    expect(sliderStepToLeverage(0, maximum)).toBe(1);
    expect(sliderStepToLeverage(LEVERAGE_SLIDER_STEPS, maximum)).toBe(maximum);
  });

  it("round-trips the end of the track exactly to the market maximum", () => {
    const maximum = ticketMaximumLeverage(181.63);
    expect(sliderStepToLeverage(leverageToSliderStep(maximum, maximum), maximum)).toBe(maximum);
  });

  it("never returns more than the maximum or less than 1x", () => {
    for (let step = -10; step <= LEVERAGE_SLIDER_STEPS + 10; step += 37) {
      const leverage = sliderStepToLeverage(step, 232.4);
      expect(leverage).toBeGreaterThanOrEqual(1);
      expect(leverage).toBeLessThanOrEqual(232.4);
    }
  });

  it("labels the maximum and drops marks that would collide with it", () => {
    const marks = leverageMarks(232.4);
    expect(marks.at(-1)?.label).toBe("232.4x");
    expect(marks.map((mark) => mark.leverage)).toContain(10);
    expect(marks.map((mark) => mark.leverage)).not.toContain(200);
    expect(marks.map((mark) => mark.label)).toEqual(["1x", "10x", "50x", "232.4x"]);
    expect(leverageMarks(20).map((mark) => mark.label)).toEqual(["1x", "5x", "10x", "20x"]);
    const steps = marks.map((mark) => mark.step);
    expect([...steps].sort((first, second) => first - second)).toEqual(steps);
  });

  it("offers presets below the maximum only", () => {
    expect(leveragePresets(5)).toEqual([1, 2, 3]);
    expect(leveragePresets(50)).toEqual([1, 2, 3, 5, 10]);
  });
});

describe("amounts", () => {
  it("parses positive decimal text only", () => {
    expect(parsePositiveDecimal("12.5")).toBe(12.5);
    expect(parsePositiveDecimal("12.")).toBe(12);
    expect(parsePositiveDecimal("0")).toBeNull();
    expect(parsePositiveDecimal("")).toBeNull();
    expect(parsePositiveDecimal("1e3")).toBeNull();
    expect(parsePositiveDecimal("-1")).toBeNull();
  });

  it("canonicalizes decimal text for chop-api", () => {
    expect(canonicalDecimalText("012.")).toBe("12");
    expect(canonicalDecimalText("0.50")).toBe("0.5");
    expect(canonicalDecimalText("100")).toBe("100");
    expect(canonicalDecimalText("0.0")).toBe("0");
  });

  it("writes numbers as plain decimal text without exponents", () => {
    expect(numberToDecimalText(64215.5, 3)).toBe("64215.5");
    expect(numberToDecimalText(0.0000123, 9)).toBe("0.0000123");
    expect(numberToDecimalText(1e-7, 20)).toBe("0.0000001");
    expect(() => numberToDecimalText(Number.NaN, 2)).toThrow(RangeError);
  });

  it("takes shares of the available balance rounded down to the cent", () => {
    expect(collateralForShare(100.07, 0.25)).toBe("25.01");
    expect(collateralForShare(100.07, 1)).toBe("100.07");
    expect(collateralForShare(0.01, 0.25)).toBe("");
    expect(collateralForShare(0, 1)).toBe("");
  });
});

const BASE_DRAFT: DraftCheckInput = {
  symbol: "SOL",
  orderType: "market",
  collateralText: "100",
  leverage: 2,
  limitPriceText: "",
  marketMaximumLeverage: 181.63,
  marketMinimumOrderUsd: 10,
  marketReduceOnly: false,
  availableUsd: 500,
};

describe("checkDraft", () => {
  it("accepts a complete market draft", () => {
    expect(checkDraft(BASE_DRAFT)).toMatchObject({
      isComplete: true,
      isValid: true,
      collateralError: null,
    });
  });

  it("refuses collateral above the available balance", () => {
    expect(checkDraft({ ...BASE_DRAFT, collateralText: "600" }).collateralError).toBe(
      "This is more than the 500 USDC available in this profile.",
    );
  });

  it("does not judge the balance when it is unknown", () => {
    expect(checkDraft({ ...BASE_DRAFT, collateralText: "600", availableUsd: null }).isValid).toBe(
      true,
    );
  });

  it("applies the market minimum, and Imperial's $15 minimum for limit orders", () => {
    expect(checkDraft({ ...BASE_DRAFT, collateralText: "4", leverage: 2 }).collateralError).toBe(
      "Position size is below this market's minimum of 10 USD.",
    );
    expect(
      checkDraft({
        ...BASE_DRAFT,
        orderType: "limit",
        limitPriceText: "50",
        collateralText: "7",
        leverage: 2,
      }).collateralError,
    ).toBe("Position size is below this market's minimum of 15 USD.");
  });

  it("refuses leverage above the market maximum with the market named", () => {
    expect(checkDraft({ ...BASE_DRAFT, leverage: 190 }).leverageError).toBe(
      "Leverage can't exceed 181.6x for SOL.",
    );
  });

  it("needs a limit price for a limit order", () => {
    const check = checkDraft({ ...BASE_DRAFT, orderType: "limit", limitPriceText: "" });
    expect(check.isComplete).toBe(false);
    expect(check.isValid).toBe(false);
  });

  it("blocks opens on a reduce-only market", () => {
    const check = checkDraft({ ...BASE_DRAFT, marketReduceOnly: true });
    expect(check.marketError).toBe("SOL accepts only closing orders on Imperial right now.");
    expect(check.isValid).toBe(false);
  });

  it("is incomplete without collateral and shows no error for an empty field", () => {
    const check = checkDraft({ ...BASE_DRAFT, collateralText: "" });
    expect(check.isComplete).toBe(false);
    expect(check.collateralError).toBeNull();
  });
});

describe("checkTriggerPrice", () => {
  const base = { markPrice: 100, liquidationPrice: 80, positionSide: "long" as const };

  it("puts a long's take profit above the mark and its stop loss below", () => {
    expect(checkTriggerPrice({ ...base, kind: "take_profit", triggerPriceText: "110" })).toBeNull();
    expect(checkTriggerPrice({ ...base, kind: "take_profit", triggerPriceText: "95" })).toBe(
      "The trigger price must be above the current mark price.",
    );
    expect(checkTriggerPrice({ ...base, kind: "stop_loss", triggerPriceText: "90" })).toBeNull();
    expect(checkTriggerPrice({ ...base, kind: "stop_loss", triggerPriceText: "105" })).toBe(
      "The trigger price must be below the current mark price.",
    );
  });

  it("reverses the sides for a short", () => {
    expect(
      checkTriggerPrice({
        ...base,
        positionSide: "short",
        liquidationPrice: 120,
        kind: "take_profit",
        triggerPriceText: "90",
      }),
    ).toBeNull();
    expect(
      checkTriggerPrice({
        ...base,
        positionSide: "short",
        liquidationPrice: 120,
        kind: "stop_loss",
        triggerPriceText: "110",
      }),
    ).toBeNull();
  });

  it("keeps a stop loss before the liquidation price", () => {
    expect(checkTriggerPrice({ ...base, kind: "stop_loss", triggerPriceText: "79" })).toBe(
      "A stop loss must sit before the position's liquidation price.",
    );
  });
});

describe("quotes and slippage", () => {
  it("flags a move larger than a tenth of the slippage limit", () => {
    // 100 bps limit: tolerance 10 bps.
    expect(hasPriceMovedBeyondTolerance(100, 100.09, 100)).toBe(false);
    expect(hasPriceMovedBeyondTolerance(100, 100.11, 100)).toBe(true);
    expect(hasPriceMovedBeyondTolerance(null, null, 100)).toBe(false);
    expect(hasPriceMovedBeyondTolerance(null, 50, 100)).toBe(true);
  });

  it("describes the liquidating move from the projection, or as an upper bound", () => {
    expect(liquidationMoveDescription(25, 3.6)).toEqual({ percent: 3.6, isUpperBound: false });
    expect(liquidationMoveDescription(25, null)).toEqual({ percent: 4, isUpperBound: true });
  });

  it("parses custom slippage percent to bps within 0.01% and 100%", () => {
    expect(slippagePercentTextToBps("0.3")).toBe(30);
    expect(slippagePercentTextToBps("100")).toBe(10_000);
    expect(slippagePercentTextToBps("0.001")).toBeNull();
    expect(slippagePercentTextToBps("101")).toBeNull();
  });

  it("formats slippage limits", () => {
    expect(formatSlippage(100)).toBe("1.0%");
    expect(formatSlippage(50)).toBe("0.5%");
    expect(formatSlippage(25)).toBe("0.25%");
  });
});

describe("degen leverage tiers", () => {
  it("derives 25x, 100x and the maximum on a 232.4x market", () => {
    expect(leverageTiers(232.4)).toEqual([
      { name: "low", leverage: 25 },
      { name: "middle", leverage: 100 },
      { name: "maximum", leverage: 232.4 },
    ]);
  });

  it("stays inside a 99x market's maximum", () => {
    expect(leverageTiers(99)).toEqual([
      { name: "low", leverage: 10 },
      { name: "middle", leverage: 25 },
      { name: "maximum", leverage: 99 },
    ]);
  });

  it("fills low-maximum markets from 1x and 2x", () => {
    expect(leverageTiers(3).map((tier) => tier.leverage)).toEqual([1, 2, 3]);
    expect(leverageTiers(5).map((tier) => tier.leverage)).toEqual([1, 2, 5]);
    expect(leverageTiers(2)).toEqual([
      { name: "middle", leverage: 1 },
      { name: "maximum", leverage: 2 },
    ]);
  });

  it("offers one tier on a 1x market and never a tier above the maximum", () => {
    expect(leverageTiers(1)).toEqual([{ name: "maximum", leverage: 1 }]);
    for (const maximumLeverage of [1, 1.5, 2, 3, 4.9, 10, 20, 50, 99, 150, 232.4, 500, 1000]) {
      const leverages = leverageTiers(maximumLeverage).map((tier) => tier.leverage);
      expect(leverages.at(-1)).toBe(maximumLeverage);
      expect(new Set(leverages).size).toBe(leverages.length);
      expect([...leverages].sort((first, second) => first - second)).toEqual(leverages);
      expect(Math.max(...leverages)).toBeLessThanOrEqual(maximumLeverage);
    }
  });
});

describe("doubling price", () => {
  it("is 100 / leverage percent away from the entry", () => {
    expect(doublingMovePercent(232)).toBeCloseTo(0.43103, 4);
    expect(doublingMovePercent(2)).toBe(50);
    expect(doublingMovePercent(0)).toBe(100);
  });

  it("sits above the entry for a long and below it for a short", () => {
    expect(doublingPrice(100, 50, "long")).toBeCloseTo(102, 9);
    expect(doublingPrice(100, 50, "short")).toBeCloseTo(98, 9);
  });

  it("never goes negative and needs a usable entry price", () => {
    expect(doublingPrice(100, 1, "short")).toBe(0);
    expect(doublingPrice(null, 10, "long")).toBeNull();
    expect(doublingPrice(0, 10, "long")).toBeNull();
    expect(doublingPrice(Number.NaN, 10, "long")).toBeNull();
  });
});
