// File: apps/web/src/lib/trading/order-ticket-math.ts
// Purpose: the order ticket's pure arithmetic and checks (T6): the leverage slider's scale (linear up to 20x, then
// logarithmic like Imperial's own, spec v1 3.2 item 6), slider marks, collateral shares of the available balance,
// position size, draft validation messages, the quote-at-submit comparison ("Prices changed"), exact decimal text for
// chop-api's order body, and the degen ticket's leverage tiers and doubling price. Nothing here touches the network
// or React, so all of it is unit tested.

/** At or below this market maximum the leverage slider is linear; above it the scale is logarithmic. */
export const LOGARITHMIC_LEVERAGE_THRESHOLD = 20;
/** The slider runs over this many integer steps; leverage is derived from the step. */
export const LEVERAGE_SLIDER_STEPS = 1000;
/** Leverage is entered and shown with one decimal (spec v1 3.2: "one decimal, x suffix"). */
export const LEVERAGE_FRACTION_DIGITS = 1;
/** Imperial docs, order types: "Minimum size: $15" for limit orders. Mirrors chop-api's check. */
export const LIMIT_ORDER_MINIMUM_USD = 15;
/** Collateral is USDC, entered to the cent. */
export const COLLATERAL_FRACTION_DIGITS = 2;
/** chop-api accepts at most 12 fraction digits in decimal text. */
const MAXIMUM_BODY_FRACTION_DIGITS = 12;

/**
 * Tick label candidates in priority order: the anchors 1x and 10x first, then the rest. A lower-priority candidate is
 * only labelled where it does not crowd a label already placed, so 10x survives on high-leverage markets.
 */
const LEVERAGE_MARK_CANDIDATES_BY_PRIORITY = [1, 10, 5, 20, 50, 100, 2, 200, 500] as const;
/** Marks closer than this share of the track to the next one are dropped so labels do not collide. */
const MINIMUM_MARK_SPACING_FRACTION = 0.14;

/** Rounds down to one decimal, so a market maximum of 232.46x offers 232.4x and never more than Imperial allows. */
export function floorLeverage(leverage: number): number {
  const scale = 10 ** LEVERAGE_FRACTION_DIGITS;
  return Math.floor(leverage * scale + 1e-9) / scale;
}

/** Rounds to one decimal (nearest), for values the trader chose. */
export function roundLeverage(leverage: number): number {
  const scale = 10 ** LEVERAGE_FRACTION_DIGITS;
  return Math.round(leverage * scale) / scale;
}

/** The highest leverage the ticket offers on a market: Imperial's maximum, floored to one decimal, at least 1x. */
export function ticketMaximumLeverage(marketMaximumLeverage: number): number {
  return Math.max(1, floorLeverage(marketMaximumLeverage));
}

function usesLogarithmicScale(maximumLeverage: number): boolean {
  return maximumLeverage > LOGARITHMIC_LEVERAGE_THRESHOLD;
}

/** Where a leverage sits on the slider, as a step from 0 to LEVERAGE_SLIDER_STEPS. */
export function leverageToSliderStep(leverage: number, maximumLeverage: number): number {
  if (maximumLeverage <= 1) {
    return 0;
  }
  const clamped = Math.min(maximumLeverage, Math.max(1, leverage));
  const fraction = usesLogarithmicScale(maximumLeverage)
    ? Math.log(clamped) / Math.log(maximumLeverage)
    : (clamped - 1) / (maximumLeverage - 1);
  return Math.round(fraction * LEVERAGE_SLIDER_STEPS);
}

/** The leverage at a slider step, rounded to one decimal and kept within 1x and the maximum. */
export function sliderStepToLeverage(step: number, maximumLeverage: number): number {
  if (maximumLeverage <= 1) {
    return 1;
  }
  const fraction = Math.min(1, Math.max(0, step / LEVERAGE_SLIDER_STEPS));
  const rawLeverage = usesLogarithmicScale(maximumLeverage)
    ? Math.exp(fraction * Math.log(maximumLeverage))
    : 1 + fraction * (maximumLeverage - 1);
  // The end of the track is exactly the maximum; elsewhere, round to the one decimal the field shows.
  if (fraction >= 1) {
    return maximumLeverage;
  }
  return Math.min(maximumLeverage, Math.max(1, roundLeverage(rawLeverage)));
}

export interface LeverageMark {
  /** Slider step the label sits under. */
  readonly step: number;
  readonly leverage: number;
  readonly label: string;
}

/** Formats a leverage for labels: "2x", "2.5x", "232.4x". */
export function formatLeverage(leverage: number): string {
  return `${String(roundLeverage(leverage))}x`;
}

/**
 * Tick labels at 1, 2, 5, 10, 20, 50, 100 and the market maximum where they fit (spec v1 3.2 item 6). The maximum
 * always gets a label; candidates are placed by priority and one that would sit too close to a placed label is
 * dropped. Marks come back sorted by position.
 */
export function leverageMarks(maximumLeverage: number): LeverageMark[] {
  const maximumStep = leverageToSliderStep(maximumLeverage, maximumLeverage);
  const minimumSpacing = MINIMUM_MARK_SPACING_FRACTION * LEVERAGE_SLIDER_STEPS;
  const marks: LeverageMark[] = [
    { step: maximumStep, leverage: maximumLeverage, label: formatLeverage(maximumLeverage) },
  ];
  for (const candidate of LEVERAGE_MARK_CANDIDATES_BY_PRIORITY) {
    if (candidate >= maximumLeverage) {
      continue;
    }
    const step = leverageToSliderStep(candidate, maximumLeverage);
    const fitsBesideEveryPlacedMark = marks.every(
      (placed) => Math.abs(placed.step - step) >= minimumSpacing,
    );
    if (fitsBesideEveryPlacedMark) {
      marks.push({ step, leverage: candidate, label: formatLeverage(candidate) });
    }
  }
  return marks.sort((first, second) => first.step - second.step);
}

/** The preset leverage chips, limited to the market maximum (passdown 2.4 b: "1x 2x 3x 5x 10x Max"). */
export function leveragePresets(maximumLeverage: number): number[] {
  return [1, 2, 3, 5, 10].filter((preset) => preset < maximumLeverage);
}

/* Degen ticket ----------------------------------------------------------------------------------------------- */

/** The three leverage tiers of the degen ticket, lowest first. The last one is always the market's maximum. */
export type LeverageTierName = "low" | "middle" | "maximum";

export interface LeverageTier {
  readonly name: LeverageTierName;
  readonly leverage: number;
}

/** Round leverage values a tier may land on, ascending. */
const LEVERAGE_TIER_LADDER = [2, 3, 5, 10, 20, 25, 50, 75, 100, 150, 200, 250, 500] as const;
/** The low tier is the highest ladder value at or below this share of the market maximum. */
const LOW_TIER_SHARE_OF_MAXIMUM = 0.125;
/** The middle tier is the highest ladder value at or below this share of the market maximum. */
const MIDDLE_TIER_SHARE_OF_MAXIMUM = 0.5;

function highestLadderValueAtOrBelow(limit: number): number | null {
  let highest: number | null = null;
  for (const ladderValue of LEVERAGE_TIER_LADDER) {
    if (ladderValue <= limit) {
      highest = ladderValue;
    }
  }
  return highest;
}

/**
 * The degen ticket's leverage tiers for one market, derived from that market's own maximum so they are valid on
 * every listing: 25x, 100x and 232.4x where Imperial allows 232.46x; 10x, 25x and 99x where it allows 99x. A market
 * with a low maximum (for example 3x) has no round value under its shares, so 1x and 2x fill in from below. Tiers
 * are distinct, ascending and never above the maximum; a 1x market has one tier.
 */
export function leverageTiers(maximumLeverage: number): LeverageTier[] {
  const maximum = Math.max(1, maximumLeverage);
  const lowerLeverages = new Set<number>();
  for (const share of [LOW_TIER_SHARE_OF_MAXIMUM, MIDDLE_TIER_SHARE_OF_MAXIMUM]) {
    const ladderValue = highestLadderValueAtOrBelow(maximum * share);
    if (ladderValue !== null && ladderValue < maximum) {
      lowerLeverages.add(ladderValue);
    }
  }
  for (const fallbackLeverage of [2, 1]) {
    if (lowerLeverages.size < 2 && fallbackLeverage < maximum) {
      lowerLeverages.add(fallbackLeverage);
    }
  }
  const ascendingLowerLeverages = [...lowerLeverages].sort((first, second) => first - second);
  const tiers: LeverageTier[] = [];
  if (ascendingLowerLeverages.length === 2) {
    const [lowLeverage = 1, middleLeverage = 1] = ascendingLowerLeverages;
    tiers.push(
      { name: "low", leverage: lowLeverage },
      { name: "middle", leverage: middleLeverage },
    );
  } else if (ascendingLowerLeverages.length === 1) {
    const [middleLeverage = 1] = ascendingLowerLeverages;
    tiers.push({ name: "middle", leverage: middleLeverage });
  }
  tiers.push({ name: "maximum", leverage: maximum });
  return tiers;
}

/**
 * The favourable price move, in percent, at which a position's unrealised profit equals its collateral, before
 * fees and funding: 100 / leverage. At 232x that is 0.431%.
 */
export function doublingMovePercent(leverage: number): number {
  return 100 / Math.max(1, leverage);
}

/**
 * The price at which unrealised profit equals the collateral, before fees and funding, measured from the entry
 * price: above it for a long, below it for a short. Null when no entry price is known. A short at 1x doubles only
 * at a price of zero, which is returned as zero and never negative.
 */
export function doublingPrice(
  entryPrice: number | null,
  leverage: number,
  side: "long" | "short",
): number | null {
  if (entryPrice === null || !Number.isFinite(entryPrice) || entryPrice <= 0) {
    return null;
  }
  const moveFraction = doublingMovePercent(leverage) / 100;
  return side === "long"
    ? entryPrice * (1 + moveFraction)
    : Math.max(0, entryPrice * (1 - moveFraction));
}

/* Amounts --------------------------------------------------------------------------------------------------- */

/** Parses ticket decimal text ("12", "12.5", "12."); null when empty or not a positive finite number. */
export function parsePositiveDecimal(text: string): number | null {
  if (!/^\d+(\.\d*)?$/.test(text)) {
    return null;
  }
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Drops a trailing "." and leading zeros so chop-api receives canonical decimal text ("012." becomes "12"). */
export function canonicalDecimalText(text: string): string {
  const [wholePart = "", fractionPart = ""] = text.split(".");
  const whole = wholePart.replace(/^0+(?=\d)/, "") || "0";
  const fraction = fractionPart.replace(/0+$/, "");
  return fraction === "" ? whole : `${whole}.${fraction}`;
}

/**
 * Exact decimal text for a number, at most `fractionDigits` digits (capped at chop-api's 12), without exponent
 * notation or trailing zeros: 64215.5 becomes "64215.5", 0.0000123 at 9 digits becomes "0.0000123".
 */
export function numberToDecimalText(value: number, fractionDigits: number): string {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError("numberToDecimalText needs a finite, non-negative number");
  }
  const digits = Math.min(MAXIMUM_BODY_FRACTION_DIGITS, Math.max(0, Math.floor(fractionDigits)));
  return canonicalDecimalText(value.toFixed(digits));
}

/**
 * Collateral for a share (0.25, 0.5, 0.75, 1) of the available balance, rounded down to the cent so it never asks for
 * more than is there.
 */
export function collateralForShare(availableUsd: number, share: number): string {
  if (!(availableUsd > 0) || !(share > 0)) {
    return "";
  }
  const cents = Math.floor(availableUsd * Math.min(1, share) * 100 + 1e-7);
  if (cents <= 0) {
    return "";
  }
  return numberToDecimalText(cents / 100, COLLATERAL_FRACTION_DIGITS);
}

/** Position size in USD: collateral times leverage (the same derivation chop-api uses). */
export function positionSizeUsd(collateralUsd: number, leverage: number): number {
  return collateralUsd * leverage;
}

/* Validation ------------------------------------------------------------------------------------------------ */

export interface DraftCheckInput {
  readonly symbol: string;
  readonly orderType: "market" | "limit";
  readonly collateralText: string;
  readonly leverage: number;
  readonly limitPriceText: string;
  /** Imperial's maximum for this market, unrounded. */
  readonly marketMaximumLeverage: number;
  readonly marketMinimumOrderUsd: number;
  readonly marketReduceOnly: boolean;
  /** Idle USDC in the profile, or null when it is not known (signed out, or the balance read failed). */
  readonly availableUsd: number | null;
}

export interface DraftCheck {
  readonly collateralError: string | null;
  readonly leverageError: string | null;
  readonly limitPriceError: string | null;
  /** A problem with the market as a whole (reduce only). */
  readonly marketError: string | null;
  /** True when every field holds a value that can be previewed (it may still carry an error to show). */
  readonly isComplete: boolean;
  /** True when nothing blocks Review. */
  readonly isValid: boolean;
}

function formatUsdLimit(value: number): string {
  return String(Number(value.toFixed(2)));
}

/** Checks a draft open order and returns the message to show under each field (spec v1 3.2, validation error). */
export function checkDraft(input: DraftCheckInput): DraftCheck {
  const collateral = parsePositiveDecimal(input.collateralText);
  const limitPrice =
    input.orderType === "limit" ? parsePositiveDecimal(input.limitPriceText) : null;
  const ticketMaximum = ticketMaximumLeverage(input.marketMaximumLeverage);

  let collateralError: string | null = null;
  if (input.collateralText !== "" && collateral === null) {
    collateralError = "Enter an amount greater than zero.";
  } else if (collateral !== null) {
    const sizeUsd = positionSizeUsd(collateral, input.leverage);
    const minimumUsd =
      input.orderType === "limit"
        ? Math.max(input.marketMinimumOrderUsd, LIMIT_ORDER_MINIMUM_USD)
        : input.marketMinimumOrderUsd;
    if (input.availableUsd !== null && collateral > input.availableUsd + 1e-9) {
      collateralError = `This is more than the ${formatUsdLimit(input.availableUsd)} USDC available in this profile.`;
    } else if (sizeUsd < minimumUsd) {
      collateralError = `Position size is below this market's minimum of ${formatUsdLimit(minimumUsd)} USD.`;
    }
  }

  let leverageError: string | null = null;
  if (!(input.leverage >= 1)) {
    leverageError = "Leverage starts at 1x.";
  } else if (input.leverage > ticketMaximum) {
    leverageError = `Leverage can't exceed ${formatLeverage(ticketMaximum)} for ${input.symbol}.`;
  }

  let limitPriceError: string | null = null;
  if (input.orderType === "limit" && input.limitPriceText !== "" && limitPrice === null) {
    limitPriceError = "Enter a price greater than zero.";
  }

  const marketError = input.marketReduceOnly
    ? `${input.symbol} accepts only closing orders on Imperial right now.`
    : null;

  const isComplete =
    collateral !== null &&
    input.leverage >= 1 &&
    (input.orderType === "market" || limitPrice !== null);

  return {
    collateralError,
    leverageError,
    limitPriceError,
    marketError,
    isComplete,
    isValid:
      isComplete &&
      collateralError === null &&
      leverageError === null &&
      limitPriceError === null &&
      marketError === null,
  };
}

/* Take profit and stop loss ---------------------------------------------------------------------------------- */

export interface TriggerCheckInput {
  readonly kind: "take_profit" | "stop_loss";
  readonly positionSide: "long" | "short";
  readonly triggerPriceText: string;
  readonly markPrice: number | null;
  readonly liquidationPrice: number | null;
}

/**
 * The trigger price rules chop-api enforces (apps/chop-api/src/trading/order-request.ts), checked here first so the
 * reason shows under the field: a long takes profit above the mark and stops below it, a short the reverse, and a
 * stop loss must sit before the liquidation price.
 */
export function checkTriggerPrice(input: TriggerCheckInput): string | null {
  if (input.triggerPriceText === "") {
    return null;
  }
  const triggerPrice = parsePositiveDecimal(input.triggerPriceText);
  if (triggerPrice === null) {
    return "Enter a price greater than zero.";
  }
  const firesAbove =
    (input.kind === "take_profit" && input.positionSide === "long") ||
    (input.kind === "stop_loss" && input.positionSide === "short");
  if (input.markPrice !== null) {
    if (firesAbove && triggerPrice <= input.markPrice) {
      return "The trigger price must be above the current mark price.";
    }
    if (!firesAbove && triggerPrice >= input.markPrice) {
      return "The trigger price must be below the current mark price.";
    }
  }
  if (input.kind === "stop_loss" && input.liquidationPrice !== null && input.liquidationPrice > 0) {
    const beyondLiquidation =
      input.positionSide === "long"
        ? triggerPrice <= input.liquidationPrice
        : triggerPrice >= input.liquidationPrice;
    if (beyondLiquidation) {
      return "A stop loss must sit before the position's liquidation price.";
    }
  }
  return null;
}

/* Quotes ---------------------------------------------------------------------------------------------------- */

/** A quote older than this at submit is replaced first (spec v1 3.2, quote freshness item 3). */
export const QUOTE_RESUBMIT_AGE_MILLISECONDS = 18_000;

/**
 * True when a fresh quote moved a reviewed price by more than a tenth of the slippage limit, which means the trader
 * must review again before the order goes (spec v1 3.2, quote freshness item 3).
 */
export function hasPriceMovedBeyondTolerance(
  reviewedPrice: number | null,
  freshPrice: number | null,
  slippageBps: number,
): boolean {
  if (reviewedPrice === null || freshPrice === null) {
    return reviewedPrice !== freshPrice;
  }
  if (reviewedPrice <= 0) {
    return freshPrice !== reviewedPrice;
  }
  const movedBps = (Math.abs(freshPrice - reviewedPrice) / reviewedPrice) * 10_000;
  return movedBps > slippageBps / 10;
}

/**
 * The adverse move that liquidates a position, for the plain line shown above 20x (spec v1 3.2 item 6). Uses the
 * preview's projected distance when there is one; otherwise 100 / leverage, which is an upper bound because
 * maintenance margin and fees bring liquidation closer.
 */
export function liquidationMoveDescription(
  leverage: number,
  projectedDistancePercent: number | null,
): { readonly percent: number; readonly isUpperBound: boolean } {
  if (projectedDistancePercent !== null && projectedDistancePercent > 0) {
    return { percent: projectedDistancePercent, isUpperBound: false };
  }
  return { percent: 100 / Math.max(1, leverage), isUpperBound: true };
}

/** Slippage limit presets in bps (spec v1 3.2 item 7: 0.1%, 0.5%, 1.0%, custom). */
export const SLIPPAGE_PRESETS_BPS = [10, 50, 100] as const;
export const MAXIMUM_SLIPPAGE_BPS = 10_000;

/** Parses a custom slippage percent ("0.3") to whole bps (30); null when not between 0.01% and 100%. */
export function slippagePercentTextToBps(text: string): number | null {
  const percent = parsePositiveDecimal(text);
  if (percent === null) {
    return null;
  }
  const bps = Math.round(percent * 100);
  return bps >= 1 && bps <= MAXIMUM_SLIPPAGE_BPS ? bps : null;
}

/** "1.0%" for 100 bps, "0.25%" for 25 bps. */
export function formatSlippage(bps: number): string {
  const percent = bps / 100;
  return `${percent.toFixed(Number.isInteger(percent * 10) ? 1 : 2)}%`;
}
