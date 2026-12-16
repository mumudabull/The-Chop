// File: apps/web/src/lib/trading/trading-test-fixtures.ts
// Purpose: chop-api response bodies for the ticket's unit tests, shaped exactly like apps/chop-api/src/routes/trading.ts
// produces them (the preview's quote figures follow Imperial's live /armada/quote answer recorded on 2026-12-13). Test
// support only: imported by *.test.ts files, never by application code.

import type { OrderCheck, TradePreview } from "./trading-api";

export const TEST_WALLET = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

export function buildPreviewBody(overrides: Partial<TradePreview> = {}): TradePreview {
  return {
    symbol: "SOL",
    side: "long",
    orderType: "market",
    collateralUsd: 100,
    leverage: 2,
    notionalUsd: 200,
    quote: {
      quoteId: "q-test-1",
      servedAt: 1_765_630_000_000,
      expiresAt: 1_765_630_020_000,
      markPrice: 140.25,
      estimatedEntryPrice: 140.27,
      priceImpactBps: 0.4,
      bookAgeMilliseconds: 120,
    },
    fees: {
      notionalUsd: 200,
      imperialFeeBps: 1,
      imperialFeeUsd: 0.02,
      builderFeeBps: null,
      builderFeeUsd: null,
      totalFeeUsd: 0.02,
      roundTripFeeBps: 2,
      breakEvenMovePercent: 0.02,
      builderFee: { status: "inactive", reason: "not_configured" },
    },
    liquidation: {
      available: true,
      price: 71.4,
      entryPrice: 140.27,
      distancePercent: 49.1,
      collateralAtRiskUsd: 100,
      seat: "1",
    },
    availability: { checked: true, available: true, reason: null },
    ...overrides,
  };
}

export function buildOrderCheckBody(overrides: Partial<OrderCheck> = {}): OrderCheck {
  return {
    checkedAt: "2026-12-13T16:00:05.000Z",
    liveOrders: [],
    recentOrders: [],
    positions: [],
    ...overrides,
  };
}
