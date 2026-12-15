// File: packages/imperial-client/src/validators/trading.test.ts
// Purpose: checks the order-ticket validators against real Imperial answers recorded on 2026-12-13 (quote,
// liquidation preview, open availability, profiles, the cross-margin account and empty account reads) and against order, preflight and
// builder-summary bodies built field by field from the spec's schemas, since those cannot be recorded without
// placing a real order or holding a builder code. Also covers malformed input and Imperial's null conventions.

import { describe, expect, it } from "vitest";
import recordedArmadaMargin from "../test-support/recorded-armada-margin.json" with { type: "json" };
import recordedEmptyAccountReads from "../test-support/recorded-empty-account-reads.json" with { type: "json" };
import recordedLiquidationPreview from "../test-support/recorded-liquidation-preview.json" with { type: "json" };
import recordedOpenAvailability from "../test-support/recorded-open-availability.json" with { type: "json" };
import recordedProfiles from "../test-support/recorded-profiles.json" with { type: "json" };
import recordedQuote from "../test-support/recorded-armada-quote.json" with { type: "json" };
import {
  armadaOpenFundingSchema,
  builderSummarySchema,
  liquidationPreviewSchema,
  liveOrdersResponseSchema,
  mobileOrderResponseSchema,
  openAvailabilitySchema,
  orderHistoryResponseSchema,
  positionsResponseSchema,
  preflightResponseSchema,
  tradingProfilesResponseSchema,
  servedQuoteSchema,
} from "./trading.js";

describe("servedQuoteSchema", () => {
  it("accepts a recorded quote and keeps only the fields the ticket reads", () => {
    const served = servedQuoteSchema.parse(recordedQuote.body);
    expect(served.quote.market).toBe("BTC");
    expect(served.quote.feeBps).toBe(1);
    expect(served.expiresAtMs - served.servedAtMs).toBe(20_000);
    expect(served.quote).not.toHaveProperty("hedgeWorstPrice");
  });

  it("rejects a quote that expires before it was served, and one without an id", () => {
    expect(
      servedQuoteSchema.safeParse({
        ...recordedQuote.body,
        expiresAtMs: recordedQuote.body.servedAtMs - 1,
      }).success,
    ).toBe(false);
    expect(servedQuoteSchema.safeParse({ ...recordedQuote.body, quoteId: "" }).success).toBe(false);
  });

  it("rejects a quote with a non-positive price", () => {
    expect(
      servedQuoteSchema.safeParse({
        ...recordedQuote.body,
        quote: { ...recordedQuote.body.quote, quotePrice: 0 },
      }).success,
    ).toBe(false);
  });
});

describe("liquidationPreviewSchema", () => {
  it("accepts a recorded preview", () => {
    const preview = liquidationPreviewSchema.parse(recordedLiquidationPreview.body);
    expect(preview.available).toBe(true);
    expect(preview.projectedLiquidationPrice).toBeGreaterThan(0);
    expect(preview.seat).toBe("isolated");
  });

  it("fills absent fields with null when no projection could be made", () => {
    expect(liquidationPreviewSchema.parse({ available: false })).toEqual({
      available: false,
      projectedLiquidationPrice: null,
      entryPrice: null,
      seat: null,
      positionSide: null,
      opensSizeUsd: null,
      closesOpposite: null,
    });
  });
});

describe("openAvailabilitySchema", () => {
  it("accepts a recorded answer and a refusal reason", () => {
    expect(openAvailabilitySchema.parse(recordedOpenAvailability.body)).toEqual({
      available: true,
      reason: null,
    });
    expect(
      openAvailabilitySchema.parse({ available: false, reason: "capacity_unavailable" }),
    ).toEqual({ available: false, reason: "capacity_unavailable" });
  });
});

describe("mobileOrderResponseSchema", () => {
  it("accepts an accepted market order (shape from the spec's MobileOrderResponse)", () => {
    const parsed = mobileOrderResponseSchema.parse({
      success: true,
      makerOnly: false,
      postOnlyRejected: false,
      wouldCross: false,
      signature: "5wHu1qwD7q3S4ALnN9cZp1mU4Yt8nB2xKx2VJ4QW2k7m",
      orderPda: null,
    });
    expect(parsed).toEqual({
      success: true,
      error: null,
      errorCode: null,
      errorDetails: null,
      orderPda: null,
      signature: "5wHu1qwD7q3S4ALnN9cZp1mU4Yt8nB2xKx2VJ4QW2k7m",
      submissionOutcome: null,
      closeFill: null,
    });
  });

  it("keeps a close fill and an unknown submission outcome", () => {
    const parsed = mobileOrderResponseSchema.parse({
      success: true,
      makerOnly: false,
      postOnlyRejected: false,
      wouldCross: false,
      submissionOutcome: "unknown",
      closeFill: {
        asset: "SOL",
        side: "long",
        exitPrice: "64.91",
        sizeClosedUsd: "250.00",
        sizeClosedBase: "3.85",
        fullyClosed: true,
        realizedPnlUsd: null,
      },
    });
    expect(parsed.submissionOutcome).toBe("unknown");
    expect(parsed.closeFill).toEqual({
      asset: "SOL",
      side: "long",
      exitPrice: "64.91",
      sizeClosedUsd: "250.00",
      fullyClosed: true,
    });
  });

  it("rejects an unknown submission outcome value and a malformed exit price", () => {
    expect(
      mobileOrderResponseSchema.safeParse({ success: false, submissionOutcome: "maybe" }).success,
    ).toBe(false);
    expect(
      mobileOrderResponseSchema.safeParse({
        success: true,
        closeFill: {
          asset: "SOL",
          side: "long",
          exitPrice: "sixty",
          sizeClosedUsd: "1",
          fullyClosed: true,
        },
      }).success,
    ).toBe(false);
  });
});

describe("preflightResponseSchema", () => {
  it("accepts ok and a refusal", () => {
    expect(preflightResponseSchema.parse({ ok: true })).toEqual({
      ok: true,
      error: null,
      errorCode: null,
    });
    expect(
      preflightResponseSchema.parse({
        ok: false,
        error: "Insufficient balance",
        errorCode: "InsufficientBalance",
      }),
    ).toEqual({ ok: false, error: "Insufficient balance", errorCode: "InsufficientBalance" });
  });
});

describe("builderSummarySchema", () => {
  const summary = {
    code: "EXAMPLE",
    builderName: "Example",
    feeBps: 2,
    feeRate1e6: 200,
    active: true,
    accruedUsdcBase: 0,
    paidUsdcBase: 0,
    claimableUsdcBase: 0,
    payouts: [],
  };

  it("keeps only the rate and status", () => {
    expect(builderSummarySchema.parse(summary)).toEqual({
      code: "EXAMPLE",
      feeBps: 2,
      feeRate1e6: 200,
      active: true,
    });
  });

  it("rejects a rate above Imperial's 10 bps cap", () => {
    expect(builderSummarySchema.safeParse({ ...summary, feeBps: 12 }).success).toBe(false);
  });
});

describe("tradingProfilesResponseSchema", () => {
  it("accepts a recorded answer with six isolated, one-way profiles", () => {
    const profiles = tradingProfilesResponseSchema.parse(recordedProfiles.body);
    expect(profiles.profiles).toHaveLength(6);
    expect(profiles.profiles.every((profile) => profile.marginMode === "isolated")).toBe(true);
    expect(profiles.profiles[0]?.positionMode).toBe("one_way");
  });
});

describe("armadaOpenFundingSchema", () => {
  it("reads drawableUsd and the cross leverage rule from a recorded answer", () => {
    expect(armadaOpenFundingSchema.parse(recordedArmadaMargin.body)).toEqual({
      drawableUsd: 0,
      crossRules: { leverageBinding: true },
    });
  });

  it("keeps an unreadable drawableUsd as null, not zero", () => {
    const parsed = armadaOpenFundingSchema.parse({
      drawableUsd: null,
      crossRules: { leverageBinding: false },
    });
    expect(parsed.drawableUsd).toBeNull();
    const missing = armadaOpenFundingSchema.parse({ crossRules: { leverageBinding: false } });
    expect(missing.drawableUsd).toBeNull();
  });

  it("rejects a negative balance or a missing rule set", () => {
    expect(
      armadaOpenFundingSchema.safeParse({ drawableUsd: -1, crossRules: { leverageBinding: true } })
        .success,
    ).toBe(false);
    expect(armadaOpenFundingSchema.safeParse({ drawableUsd: 5 }).success).toBe(false);
  });
});

describe("account reads", () => {
  it("accepts the recorded empty positions, orders and history", () => {
    expect(positionsResponseSchema.parse(recordedEmptyAccountReads.positions.body)).toEqual({
      dataList: [],
    });
    expect(liveOrdersResponseSchema.parse(recordedEmptyAccountReads.orders.body)).toEqual({
      passthroughOrders: [],
    });
    expect(orderHistoryResponseSchema.parse(recordedEmptyAccountReads.orderHistory.body)).toEqual({
      orders: [],
    });
  });

  it("accepts an open position row (shape from the spec's LifecycleResponse)", () => {
    const parsed = positionsResponseSchema.parse({
      dataList: [
        {
          id: "7d0b2f2e-3f3c-4b55-9a3e-1df7c0a1e9a1",
          positionPda: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
          wallet: "J1B5P6LeXPDLpsTKY8w7TXFW7zPN7r5MQzBePMNofD6A",
          source: "armada",
          side: "long",
          asset: "BTC",
          totalFeesUsd: "0.02",
          fees: {},
          status: "open",
          openedAt: 1_797_170_000,
          lastActionAt: 1_797_170_000,
          underwriter: "7",
          actions: [],
          profileIndex: 0,
          sizeUsd: "100.00",
          entryPrice: "47959.5",
          markPrice: "47960.1",
          liquidationPrice: "43267.1",
          collateralUsd: "10.00",
          sunriseMarginSeat: "1",
        },
      ],
    });
    expect(parsed.dataList[0]?.sunriseSeat).toBeNull();
    expect(parsed.dataList[0]?.sunriseMarginSeat).toBe("1");
    expect(parsed.dataList[0]?.liquidationPrice).toBe("43267.1");
  });

  it("rejects a position whose size is not a number", () => {
    expect(
      positionsResponseSchema.safeParse({
        dataList: [
          {
            id: "a",
            positionPda: "b",
            asset: "BTC",
            side: "long",
            status: "open",
            openedAt: 1,
            lastActionAt: 1,
            sizeUsd: "lots",
          },
        ],
      }).success,
    ).toBe(false);
  });
});
