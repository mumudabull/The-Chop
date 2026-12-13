// File: apps/chop-api/src/trading/fee-math.ts
// Purpose: the arithmetic behind the ticket's FeeBlock and LiquidationBlock: position size from collateral and
// leverage, Imperial's fee and The Chop's builder fee as separate USD amounts, the price move that covers a round
// trip's fees, and the distance from entry to the liquidation price. Pure functions, so the same numbers can be
// tested exactly and shown identically wherever the ticket renders them.

/** One basis point is 1/10,000 of notional. */
const BASIS_POINTS_PER_UNIT = 10_000;

/** Rounds a USD amount to whole cents (half away from zero), the precision the ticket shows. */
export function roundToCents(amountUsd: number): number {
  return (Math.sign(amountUsd) * Math.round(Math.abs(amountUsd) * 100 + Number.EPSILON)) / 100;
}

/** Position notional in USD: the collateral the trader commits times the leverage they chose. */
export function positionSizeUsd(collateralUsd: number, leverage: number): number {
  return collateralUsd * leverage;
}

/** A fee rate in bps applied to a notional, in USD (not rounded). */
export function feeForNotional(notionalUsd: number, feeBps: number): number {
  return (notionalUsd * feeBps) / BASIS_POINTS_PER_UNIT;
}

export interface FeeBreakdownInput {
  /** The order's notional in USD. */
  readonly notionalUsd: number;
  /** Imperial's per-leg fee from the live quote (`quote.feeBps`). */
  readonly imperialFeeBps: number;
  /** The Chop's builder fee rate, or null when no builder code is active (nothing is charged). */
  readonly builderFeeBps: number | null;
}

export interface FeeBreakdown {
  readonly notionalUsd: number;
  readonly imperialFeeBps: number;
  /** Imperial's fee on this fill (the open), in USD, rounded to cents for display. */
  readonly imperialFeeUsd: number;
  readonly builderFeeBps: number | null;
  /** The Chop's fee on this fill, in USD, or null when no builder code is active. */
  readonly builderFeeUsd: number | null;
  /** Both fees on this fill. */
  readonly totalFeeUsd: number;
  /**
   * Fees for opening and later closing the same notional, in bps: both legs pay both fees (Imperial charges its fee
   * per fill; builder codes charge "on both open and close").
   */
  readonly roundTripFeeBps: number;
  /** The price move, in percent, that pays the round trip's fees. Fees only: price impact is shown on its own. */
  readonly breakEvenMovePercent: number;
}

/**
 * Splits the fees of one fill into Imperial's and The Chop's. Each USD figure is computed from the unrounded
 * notional and rounded once, so the two lines always add up to the total shown (to the cent).
 */
export function computeFeeBreakdown(input: FeeBreakdownInput): FeeBreakdown {
  const imperialFeeUsd = roundToCents(feeForNotional(input.notionalUsd, input.imperialFeeBps));
  const builderFeeUsd =
    input.builderFeeBps === null
      ? null
      : roundToCents(feeForNotional(input.notionalUsd, input.builderFeeBps));
  const perLegFeeBps = input.imperialFeeBps + (input.builderFeeBps ?? 0);
  const roundTripFeeBps = perLegFeeBps * 2;
  return {
    notionalUsd: input.notionalUsd,
    imperialFeeBps: input.imperialFeeBps,
    imperialFeeUsd,
    builderFeeBps: input.builderFeeBps,
    builderFeeUsd,
    totalFeeUsd: roundToCents(imperialFeeUsd + (builderFeeUsd ?? 0)),
    roundTripFeeBps,
    breakEvenMovePercent: roundTripFeeBps / 100,
  };
}

/**
 * How far price must move against the position, in percent of the entry price, to reach the liquidation price.
 * Positive when the liquidation price sits on the losing side of the entry (the normal case); null when there is
 * nothing to measure.
 */
export function liquidationDistancePercent(
  side: "long" | "short",
  entryPrice: number,
  liquidationPrice: number,
): number | null {
  if (!(entryPrice > 0) || !(liquidationPrice > 0)) {
    return null;
  }
  const signedMove =
    side === "long"
      ? (entryPrice - liquidationPrice) / entryPrice
      : (liquidationPrice - entryPrice) / entryPrice;
  return signedMove * 100;
}
