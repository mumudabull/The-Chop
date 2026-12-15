// File: apps/chop-api/src/trading/order-request.test.ts
// Purpose: checks chop-api's order contract and its translation into Imperial's MobileCreateOrderRequest: body
// validation, size derived from collateral and leverage, exact unit scales, the builder code added server-side only
// when active, market limit checks with plain reasons, limit and trigger directions, and closes and TP/SL that take
// their side and seat from Imperial's position row.

import type { ValidatedOpenPosition } from "@the-chop/imperial-client";
import { describe, expect, it } from "vitest";
import type { MarketView } from "../market-data/market-data-service.js";
import {
  OrderRequestError,
  buildCloseOrderRequest,
  buildOpenOrderRequest,
  buildTriggerOrderRequest,
  closingSeatFor,
  orderBodySchema,
  triggerConditionFor,
  type CloseOrderBody,
  type OpenOrderBody,
  type TriggerOrderBody,
} from "./order-request.js";

const WALLET = "J1B5P6LeXPDLpsTKY8w7TXFW7zPN7r5MQzBePMNofD6A";
const CLIENT_ORDER_ID = "0b6c3a52-6f7e-4f2e-9a2d-3c1e7a9b5d10";
const BUILDER = { code: "CHOPTESTCODE", feeBps: 2 } as const;

const BTC: MarketView = {
  symbol: "BTC",
  category: "crypto",
  displayName: "Bitcoin",
  marketId: 1,
  markPrice: 47_942.3,
  dailyPriceChangePercent: -0.06,
  bestBid: null,
  bestAsk: null,
  priceSource: "rest",
  priceObservedAt: "2026-12-13T15:35:19.000Z",
  fundingRateHourlyPercent: 0.0003,
  referenceFundingRateHourlyPercent: 0,
  volume24hUsd: 5_697_992,
  openInterest: 10.7,
  maxLeverage: 232.46,
  crossMaxLeverage: 227.27,
  reduceOnly: false,
  priceDecimals: 1,
  sizeDecimals: 5,
  minOrderUsd: 10,
  minBaseAmount: 0.00007,
  listedAt: null,
};

function openBody(overrides: Partial<OpenOrderBody> = {}): OpenOrderBody {
  return {
    kind: "open_market",
    wallet: WALLET,
    profileIndex: 0,
    symbol: "BTC",
    clientOrderId: CLIENT_ORDER_ID,
    slippageBps: 100,
    side: "long",
    collateralUsd: "10",
    leverage: 10,
    marketPrice: "47959.59",
    quoteId: "ade717d4-0916-4d4a-b710-5c280bc95e47",
    ...overrides,
  };
}

function position(overrides: Partial<ValidatedOpenPosition> = {}): ValidatedOpenPosition {
  return {
    id: "7d0b2f2e-3f3c-4b55-9a3e-1df7c0a1e9a1",
    positionPda: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
    asset: "BTC",
    side: "long",
    status: "open",
    openedAt: 1_797_170_000,
    lastActionAt: 1_797_170_000,
    profileIndex: 0,
    sizeUsd: "100",
    entryPrice: "47959.5",
    markPrice: "47942.3",
    liquidationPrice: "43267.1",
    collateralUsd: "10",
    sunriseSeat: null,
    sunriseMarginSeat: "1",
    ...overrides,
  };
}

describe("orderBodySchema", () => {
  it("accepts a market open and upper-cases the symbol", () => {
    const parsed = orderBodySchema.parse({ ...openBody(), symbol: "btc" });
    expect(parsed.symbol).toBe("BTC");
  });

  it.each([
    ["a limit without a price", { kind: "open_limit" }],
    ["a market order with a limit price", { limitPrice: "47000" }],
    ["zero slippage", { slippageBps: 0 }],
    ["a non-uuid client id", { clientOrderId: "press-1" }],
    ["a wallet that is not a public key", { wallet: "not-a-wallet" }],
    ["collateral written with a comma", { collateralUsd: "1,000" }],
    ["zero collateral", { collateralUsd: "0" }],
    ["an unexpected field", { builderCode: "SOMEONE_ELSE" }],
  ])("refuses %s", (_description, overrides) => {
    expect(orderBodySchema.safeParse({ ...openBody(), ...overrides }).success).toBe(false);
  });
});

describe("buildOpenOrderRequest", () => {
  it("builds a market open at Imperial's scales with the builder code added", () => {
    const request = buildOpenOrderRequest(openBody(), BTC, BUILDER, { includeQuoteId: true });
    expect(request).toEqual({
      wallet: WALLET,
      symbol: "BTC",
      underwriter: 7,
      action: 0,
      side: 0,
      orderType: 0,
      triggerCondition: 0,
      triggerPrice: 0,
      sizeUsd: 100_000_000,
      collateralAmount: 10_000_000,
      slippageBps: 100,
      marketPrice: 47_959_590_000,
      leverage: 10,
      profileIndex: 0,
      priority: 0,
      fundingStatus: 0,
      requestedHedgeVenue: 0,
      quoteId: "ade717d4-0916-4d4a-b710-5c280bc95e47",
      builderCode: "CHOPTESTCODE",
    });
  });

  it("sends no builder code when the fee is not active, and no quote id when asked not to", () => {
    const request = buildOpenOrderRequest(openBody(), BTC, null, { includeQuoteId: false });
    expect(request).not.toHaveProperty("builderCode");
    expect(request).not.toHaveProperty("quoteId");
  });

  it("builds a limit short that rests above the price, and a limit long below", () => {
    const short = buildOpenOrderRequest(
      openBody({ kind: "open_limit", side: "short", limitPrice: "49000.5", collateralUsd: "20" }),
      BTC,
      null,
      { includeQuoteId: false },
    );
    expect(short).toMatchObject({
      orderType: 1,
      side: 1,
      triggerCondition: 0,
      triggerPrice: 49_000_500_000_000,
    });
    const long = buildOpenOrderRequest(
      openBody({ kind: "open_limit", limitPrice: "46000", collateralUsd: "20" }),
      BTC,
      null,
      { includeQuoteId: false },
    );
    expect(long).toMatchObject({ orderType: 1, side: 0, triggerCondition: 1 });
  });

  it.each([
    ["leverage above the market's cap", openBody({ leverage: 240 }), "LEVERAGE_ABOVE_MARKET_MAX"],
    [
      "a size below the market minimum",
      openBody({ collateralUsd: "0.5", leverage: 10 }),
      "SIZE_BELOW_MINIMUM",
    ],
    [
      "a limit order under 15 USD",
      openBody({ kind: "open_limit", limitPrice: "46000", collateralUsd: "1.2", leverage: 10 }),
      "SIZE_BELOW_MINIMUM",
    ],
    ["a stale market price", openBody({ marketPrice: "30000" }), "STALE_PRICE"],
  ])("refuses %s with a plain reason", (_description, body, code) => {
    try {
      buildOpenOrderRequest(body, BTC, null, { includeQuoteId: true });
      expect.unreachable("the order should have been refused");
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(OrderRequestError);
      expect((error as OrderRequestError).code).toBe(code);
    }
  });

  it("refuses opens on a reduce-only market", () => {
    expect(() =>
      buildOpenOrderRequest(openBody(), { ...BTC, reduceOnly: true }, null, {
        includeQuoteId: true,
      }),
    ).toThrow(/accepts only closing orders/);
  });
});

describe("closes and triggers", () => {
  const closeBody: CloseOrderBody = {
    kind: "close_market",
    wallet: WALLET,
    profileIndex: 0,
    symbol: "BTC",
    clientOrderId: CLIENT_ORDER_ID,
    slippageBps: 100,
    positionId: "7d0b2f2e-3f3c-4b55-9a3e-1df7c0a1e9a1",
    marketPrice: "47942.3",
  };

  it("closes the whole position on its own side and seat", () => {
    const request = buildCloseOrderRequest(closeBody, position({ side: "short" }), BUILDER);
    expect(request).toMatchObject({
      action: 1,
      side: 1,
      orderType: 0,
      closeBps: 10_000,
      sizeUsd: 0,
      collateralAmount: 0,
      marketPrice: 47_942_300_000,
      extraData: { sunriseSeat: 1 },
      builderCode: "CHOPTESTCODE",
    });
  });

  it("derives the closing seat from Imperial's row", () => {
    expect(closingSeatFor(position({ sunriseSeat: 3 }))).toBe(3);
    expect(closingSeatFor(position({ sunriseMarginSeat: null }))).toBe(0);
    expect(closingSeatFor(position({ sunriseMarginSeat: "2" }))).toBe(2);
    expect(closingSeatFor(position({ sunriseMarginSeat: "4hXm…" }))).toBeNull();
  });

  it("points take profit and stop loss the right way for each side", () => {
    expect(triggerConditionFor("take_profit", "long")).toBe(0);
    expect(triggerConditionFor("stop_loss", "long")).toBe(1);
    expect(triggerConditionFor("take_profit", "short")).toBe(1);
    expect(triggerConditionFor("stop_loss", "short")).toBe(0);
  });

  const triggerBody = (overrides: Partial<TriggerOrderBody>): TriggerOrderBody => ({
    kind: "take_profit",
    wallet: WALLET,
    profileIndex: 0,
    symbol: "BTC",
    clientOrderId: CLIENT_ORDER_ID,
    slippageBps: 100,
    positionId: "7d0b2f2e-3f3c-4b55-9a3e-1df7c0a1e9a1",
    triggerPrice: "52000",
    ...overrides,
  });

  it("builds a take profit as a stop-limit close with its role", () => {
    const request = buildTriggerOrderRequest(triggerBody({}), position(), BTC, null);
    expect(request).toMatchObject({
      action: 1,
      side: 0,
      orderType: 2,
      triggerCondition: 0,
      triggerPrice: 52_000_000_000_000,
      closeBps: 10_000,
      extraData: { closeRole: "tp", sunriseSeat: 1 },
    });
  });

  it.each([
    [
      "a take profit below the mark on a long",
      triggerBody({ triggerPrice: "47000" }),
      "TRIGGER_ON_WRONG_SIDE",
    ],
    [
      "a stop loss above the mark on a long",
      triggerBody({ kind: "stop_loss", triggerPrice: "48500" }),
      "TRIGGER_ON_WRONG_SIDE",
    ],
    [
      "a stop loss beyond the liquidation price",
      triggerBody({ kind: "stop_loss", triggerPrice: "43000" }),
      "STOP_BEYOND_LIQUIDATION",
    ],
  ])("refuses %s", (_description, body, code) => {
    try {
      buildTriggerOrderRequest(body, position(), BTC, null);
      expect.unreachable("the trigger should have been refused");
    } catch (error: unknown) {
      expect((error as OrderRequestError).code).toBe(code);
    }
  });

  it("refuses a position row with an unknown side instead of guessing", () => {
    expect(() => buildCloseOrderRequest(closeBody, position({ side: "flat" }), null)).toThrow(
      OrderRequestError,
    );
  });
});
