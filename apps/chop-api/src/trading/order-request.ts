// File: apps/chop-api/src/trading/order-request.ts
// Purpose: chop-api's own order contract with the web app and its translation into Imperial's
// MobileCreateOrderRequest. The browser describes what the trader chose (a market or limit open with collateral and
// leverage, a take profit or stop loss on an open position, or a market close) in plain units; chop-api checks it
// against the market's limits, derives the size, converts every amount exactly to Imperial's integer scales, and
// adds the builder code itself, so the code never passes through the browser. Closing orders read the side and
// margin seat from Imperial's own position row, never from the browser.

import type { components, ValidatedOpenPosition } from "@the-chop/imperial-client";
import { z } from "zod";
import { decodeWalletPublicKey } from "../auth/sign-in-message.js";
import type { MarketView } from "../market-data/market-data-service.js";
import type { ActiveBuilderCode } from "./builder-fee-status.js";
import { positionSizeUsd } from "./fee-math.js";
import {
  MICRO_DECIMALS,
  ORACLE_DECIMALS,
  decimalTextToNumber,
  decimalTextToScaledInteger,
  isDecimalText,
  numberToScaledInteger,
} from "./order-units.js";

export type ImperialOrderRequest = components["schemas"]["MobileCreateOrderRequest"];

/** Imperial's execution venue for every new order (spec: "Send `7` (Armada)"). */
const ARMADA_UNDERWRITER = 7;
/** MobileCreateOrderRequest.action. */
const ACTION_INCREASE = 0;
const ACTION_DECREASE = 1;
/** MobileCreateOrderRequest.orderType: 0 Market, 1 Limit, 2 StopLimit ("the usual type for TP/SL legs"). */
const ORDER_TYPE_MARKET = 0;
const ORDER_TYPE_LIMIT = 1;
const ORDER_TYPE_STOP_LIMIT = 2;
/** MobileCreateOrderRequest.triggerCondition: 0 Above, 1 Below. */
const TRIGGER_ABOVE = 0;
const TRIGGER_BELOW = 1;
/** closeBps that closes the whole live position, evaluated at execution so drift cannot leave dust. */
const FULL_CLOSE_BPS = 10_000;
/** Imperial docs, order types: "Minimum size: $15" for limit orders. */
export const LIMIT_ORDER_MINIMUM_USD = 15;
/**
 * A market order's `marketPrice` more than this far from chop-api's own mark is refused before it reaches Imperial.
 * It catches a ticket left open in a sleeping tab. [Assumption] 20% is wide enough never to block a live price on a
 * fast market; Imperial applies its own, stricter staleness check on top.
 */
export const MARKET_PRICE_SANITY_FRACTION = 0.2;

const SYMBOL_PATTERN = /^[A-Za-z0-9]{1,32}$/;

const walletSchema = z
  .string()
  .max(64)
  .refine((wallet) => decodeWalletPublicKey(wallet) !== null, {
    error: "wallet is not a Solana public key",
  });

/** Decimal text as the ticket's inputs produce it ("12", "0.5"); at most 12 fraction digits. */
const decimalTextSchema = z
  .string()
  .max(32)
  .refine((text) => isDecimalText(text) && (text.split(".")[1]?.length ?? 0) <= 12, {
    error: "must be a decimal number",
  });

const positiveDecimalTextSchema = decimalTextSchema.refine((text) => Number(text) > 0, {
  error: "must be greater than zero",
});

const commonFields = {
  wallet: walletSchema,
  profileIndex: z.number().int().min(0).max(5),
  symbol: z
    .string()
    .regex(SYMBOL_PATTERN)
    .transform((symbol) => symbol.toUpperCase()),
  /** Chosen by the browser per press of Confirm; a repeat is refused instead of being sent again. */
  clientOrderId: z.uuid(),
  // Spec: required, 1 to 10000; 0 is refused.
  slippageBps: z.number().int().min(1).max(10_000),
};

export const openOrderBodySchema = z
  .object({
    ...commonFields,
    kind: z.enum(["open_market", "open_limit"]),
    side: z.enum(["long", "short"]),
    /** The position's full margin in USDC (spec: `collateralAmount` is the full margin, never a top-up). */
    collateralUsd: positiveDecimalTextSchema,
    leverage: z.number().min(1).max(1_000),
    /** The price the trader expects, the quote's estimated entry. Imperial measures the slippage band against it. */
    marketPrice: positiveDecimalTextSchema,
    limitPrice: positiveDecimalTextSchema.optional(),
    /** From the preview's quote; optional because an expired quote is ignored by Imperial anyway. */
    quoteId: z.string().min(1).max(128).optional(),
  })
  .strict()
  .superRefine((body, context) => {
    if (body.kind === "open_limit" && body.limitPrice === undefined) {
      context.addIssue({
        code: "custom",
        path: ["limitPrice"],
        message: "a limit order needs a price",
      });
    }
    if (body.kind === "open_market" && body.limitPrice !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["limitPrice"],
        message: "a market order takes no limit price",
      });
    }
  });

export const closeOrderBodySchema = z
  .object({
    ...commonFields,
    kind: z.literal("close_market"),
    /** Imperial's lifecycle id of the position to close (`id` on GET /positions). */
    positionId: z.string().min(1).max(128),
    marketPrice: positiveDecimalTextSchema,
  })
  .strict();

export const triggerOrderBodySchema = z
  .object({
    ...commonFields,
    kind: z.enum(["take_profit", "stop_loss"]),
    positionId: z.string().min(1).max(128),
    triggerPrice: positiveDecimalTextSchema,
  })
  .strict();

export const orderBodySchema = z.union([
  openOrderBodySchema,
  closeOrderBodySchema,
  triggerOrderBodySchema,
]);

export type OpenOrderBody = z.infer<typeof openOrderBodySchema>;
export type CloseOrderBody = z.infer<typeof closeOrderBodySchema>;
export type TriggerOrderBody = z.infer<typeof triggerOrderBodySchema>;
export type OrderBody = z.infer<typeof orderBodySchema>;

/** A body that names a position (close, take profit, stop loss). */
export type PositionOrderBody = CloseOrderBody | TriggerOrderBody;

export function isPositionOrderBody(body: OrderBody): body is PositionOrderBody {
  return body.kind === "close_market" || body.kind === "take_profit" || body.kind === "stop_loss";
}

/** A check that failed before anything was sent to Imperial. The message is safe to show the trader. */
export class OrderRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "OrderRequestError";
  }
}

/** Formats a limit for an error message without trailing zeros ("232.46"). */
function formatLimit(value: number): string {
  return String(Number(value.toFixed(2)));
}

function assertMarketPriceNearMark(marketPrice: number, market: MarketView): void {
  if (market.markPrice === null) {
    return;
  }
  const deviation = Math.abs(marketPrice - market.markPrice) / market.markPrice;
  if (deviation > MARKET_PRICE_SANITY_FRACTION) {
    throw new OrderRequestError(
      "STALE_PRICE",
      "The price on this ticket is far from the current mark. Refresh the quote and review again.",
    );
  }
}

/** The size of an open in USD, derived from collateral and leverage exactly as the preview derives it. */
export function openOrderSizeUsd(body: Pick<OpenOrderBody, "collateralUsd" | "leverage">): number {
  return positionSizeUsd(decimalTextToNumber(body.collateralUsd), body.leverage);
}

/**
 * Checks an open against the market's limits as chop-api last read them. Imperial re-checks everything; these
 * checks exist so the trader gets a plain reason before an order is sent.
 */
export function validateOpenAgainstMarket(body: OpenOrderBody, market: MarketView): number {
  if (market.reduceOnly) {
    throw new OrderRequestError(
      "MARKET_REDUCE_ONLY",
      `${market.symbol} accepts only closing orders on Imperial right now.`,
    );
  }
  if (body.leverage > market.maxLeverage) {
    throw new OrderRequestError(
      "LEVERAGE_ABOVE_MARKET_MAX",
      `Leverage can't exceed ${formatLimit(market.maxLeverage)}x for ${market.symbol}.`,
    );
  }
  const sizeUsd = openOrderSizeUsd(body);
  const minimumUsd =
    body.kind === "open_limit"
      ? Math.max(market.minOrderUsd, LIMIT_ORDER_MINIMUM_USD)
      : market.minOrderUsd;
  if (sizeUsd < minimumUsd) {
    throw new OrderRequestError(
      "SIZE_BELOW_MINIMUM",
      `Position size is below this market's minimum of ${formatLimit(minimumUsd)} USD.`,
    );
  }
  if (body.kind === "open_market") {
    assertMarketPriceNearMark(decimalTextToNumber(body.marketPrice), market);
  }
  return sizeUsd;
}

/**
 * Builds Imperial's request for a market or limit open.
 * [Assumption] A limit long rests until the price is at or below the limit (triggerCondition Below) and a limit
 * short until it is at or above (Above). The spec defines the codes but gives no limit example; POST
 * /mobile/orders/preflight is run on every Review, so a wrong direction surfaces as Imperial's refusal before
 * anything is placed.
 */
export function buildOpenOrderRequest(
  body: OpenOrderBody,
  market: MarketView,
  builder: ActiveBuilderCode | null,
  options: { readonly includeQuoteId: boolean },
): ImperialOrderRequest {
  const sizeUsd = validateOpenAgainstMarket(body, market);
  const isLimit = body.kind === "open_limit";
  const request: ImperialOrderRequest = {
    wallet: body.wallet,
    symbol: market.symbol,
    underwriter: ARMADA_UNDERWRITER,
    action: ACTION_INCREASE,
    side: body.side === "long" ? 0 : 1,
    orderType: isLimit ? ORDER_TYPE_LIMIT : ORDER_TYPE_MARKET,
    triggerCondition: isLimit && body.side === "long" ? TRIGGER_BELOW : TRIGGER_ABOVE,
    triggerPrice:
      isLimit && body.limitPrice !== undefined
        ? decimalTextToScaledInteger(body.limitPrice, ORACLE_DECIMALS)
        : 0,
    sizeUsd: numberToScaledInteger(sizeUsd, MICRO_DECIMALS),
    collateralAmount: decimalTextToScaledInteger(body.collateralUsd, MICRO_DECIMALS),
    slippageBps: body.slippageBps,
    marketPrice: decimalTextToScaledInteger(body.marketPrice, MICRO_DECIMALS),
    leverage: body.leverage,
    profileIndex: body.profileIndex,
    priority: 0,
    fundingStatus: 0,
    requestedHedgeVenue: 0,
  };
  // Without `extraData.sunriseSeat` an increase opens on the profile's own margin mode (spec), which is what the
  // ticket shows; naming a seat could only add a MarginModeSeatMismatch refusal.
  if (options.includeQuoteId && body.quoteId !== undefined) {
    request.quoteId = body.quoteId;
  }
  if (builder !== null) {
    request.builderCode = builder.code;
  }
  return request;
}

/**
 * The margin seat a close of this position must carry (spec: "Closes should carry the target position's seat").
 * `sunriseSeat` is set only on a hedge-mode leg in the cross account's second slot (3); otherwise a null
 * `sunriseMarginSeat` means cross (0) and an isolated position carries its isolated account's identifier.
 * [Assumption] That identifier is the seat number 1 or 2 written as text; anything else is left out, which lets
 * Imperial use the position's own account (closes are never refused for their seat).
 */
export function closingSeatFor(position: ValidatedOpenPosition): number | null {
  if (position.sunriseSeat !== null) {
    return position.sunriseSeat;
  }
  if (position.sunriseMarginSeat === null) {
    return 0;
  }
  const seat = Number(position.sunriseMarginSeat);
  return seat === 1 || seat === 2 ? seat : null;
}

function positionSideCode(position: ValidatedOpenPosition): 0 | 1 {
  if (position.side === "long") {
    return 0;
  }
  if (position.side === "short") {
    return 1;
  }
  throw new OrderRequestError(
    "POSITION_UNREADABLE",
    "Imperial reported this position with an unknown side. Nothing was sent.",
  );
}

/**
 * Builds Imperial's request for a full market close of `position`.
 * [Assumption] A close carries the position's own side with `action: 1` (the spec's reverse call likewise sends the
 * position's side). Preflight runs before every close, so a wrong reading surfaces as a refusal.
 */
export function buildCloseOrderRequest(
  body: CloseOrderBody,
  position: ValidatedOpenPosition,
  builder: ActiveBuilderCode | null,
): ImperialOrderRequest {
  const seat = closingSeatFor(position);
  const request: ImperialOrderRequest = {
    wallet: body.wallet,
    symbol: position.asset,
    underwriter: ARMADA_UNDERWRITER,
    action: ACTION_DECREASE,
    side: positionSideCode(position),
    orderType: ORDER_TYPE_MARKET,
    triggerCondition: TRIGGER_ABOVE,
    triggerPrice: 0,
    sizeUsd: 0,
    closeBps: FULL_CLOSE_BPS,
    collateralAmount: 0,
    slippageBps: body.slippageBps,
    marketPrice: decimalTextToScaledInteger(body.marketPrice, MICRO_DECIMALS),
    profileIndex: body.profileIndex,
    priority: 0,
    fundingStatus: 0,
    requestedHedgeVenue: 0,
  };
  if (seat !== null) {
    request.extraData = { sunriseSeat: seat };
  }
  if (builder !== null) {
    request.builderCode = builder.code;
  }
  return request;
}

/**
 * The trigger direction for a take profit or stop loss: a long takes profit above and stops below its entry, a short
 * the reverse. Imperial refuses a leg whose `closeRole` and direction disagree (spec, extraData).
 */
export function triggerConditionFor(
  kind: TriggerOrderBody["kind"],
  positionSide: "long" | "short",
): typeof TRIGGER_ABOVE | typeof TRIGGER_BELOW {
  const firesAbove =
    (kind === "take_profit" && positionSide === "long") ||
    (kind === "stop_loss" && positionSide === "short");
  return firesAbove ? TRIGGER_ABOVE : TRIGGER_BELOW;
}

/**
 * Checks a trigger price against the live mark and the position's liquidation price, with the reasons Imperial
 * documents: a take profit must sit on the profitable side of the mark, a stop loss on the losing side, and "a stop
 * loss must sit before your liquidation price".
 */
export function validateTriggerPrice(
  body: TriggerOrderBody,
  position: ValidatedOpenPosition,
  market: MarketView,
): void {
  const side = position.side === "short" ? "short" : "long";
  const triggerPrice = decimalTextToNumber(body.triggerPrice);
  const condition = triggerConditionFor(body.kind, side);
  if (market.markPrice !== null) {
    const wouldFireNow =
      condition === TRIGGER_ABOVE
        ? triggerPrice <= market.markPrice
        : triggerPrice >= market.markPrice;
    if (wouldFireNow) {
      throw new OrderRequestError(
        "TRIGGER_ON_WRONG_SIDE",
        condition === TRIGGER_ABOVE
          ? "The trigger price must be above the current mark price."
          : "The trigger price must be below the current mark price.",
      );
    }
  }
  if (body.kind === "stop_loss" && position.liquidationPrice !== null) {
    const liquidationPrice = Number(position.liquidationPrice);
    const beyondLiquidation =
      side === "long" ? triggerPrice <= liquidationPrice : triggerPrice >= liquidationPrice;
    if (liquidationPrice > 0 && beyondLiquidation) {
      throw new OrderRequestError(
        "STOP_BEYOND_LIQUIDATION",
        "A stop loss must sit before the position's liquidation price.",
      );
    }
  }
}

/** Builds Imperial's request for a take profit or stop loss that closes the whole position when it fires. */
export function buildTriggerOrderRequest(
  body: TriggerOrderBody,
  position: ValidatedOpenPosition,
  market: MarketView,
  builder: ActiveBuilderCode | null,
): ImperialOrderRequest {
  validateTriggerPrice(body, position, market);
  const sideCode = positionSideCode(position);
  const seat = closingSeatFor(position);
  const extraData: Record<string, unknown> = {
    closeRole: body.kind === "take_profit" ? "tp" : "sl",
  };
  if (seat !== null) {
    extraData["sunriseSeat"] = seat;
  }
  const request: ImperialOrderRequest = {
    wallet: body.wallet,
    symbol: position.asset,
    underwriter: ARMADA_UNDERWRITER,
    action: ACTION_DECREASE,
    side: sideCode,
    orderType: ORDER_TYPE_STOP_LIMIT,
    triggerCondition: triggerConditionFor(body.kind, sideCode === 0 ? "long" : "short"),
    triggerPrice: decimalTextToScaledInteger(body.triggerPrice, ORACLE_DECIMALS),
    sizeUsd: 0,
    closeBps: FULL_CLOSE_BPS,
    collateralAmount: 0,
    slippageBps: body.slippageBps,
    profileIndex: body.profileIndex,
    priority: 0,
    fundingStatus: 0,
    requestedHedgeVenue: 0,
    extraData,
  };
  if (builder !== null) {
    request.builderCode = builder.code;
  }
  return request;
}
