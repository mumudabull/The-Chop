// File: packages/imperial-client/src/validators/armada-market-listing.test.ts
// Purpose: tests for the market-listing and halt-status validators against recorded Imperial responses, plus the
// per-entry rejection rules (bad rows and duplicates are skipped, a non-array body is a contract break).

import { describe, expect, it } from "vitest";
import recordedMarkets from "../test-support/recorded-armada-markets.json" with { type: "json" };
import { parseArmadaMarketListings } from "./armada-market-listing.js";
import { haltStatusSchema } from "./halt-status.js";

describe("parseArmadaMarketListings", () => {
  it("accepts every entry of a recorded /armada/markets response", () => {
    const result = parseArmadaMarketListings(recordedMarkets.body);

    expect(result.rejectedEntries).toEqual([]);
    expect(result.markets.map((market) => market.symbol)).toEqual(["ETH", "BTC", "1000TOSHI"]);
    const btc = result.markets.find((market) => market.symbol === "BTC");
    expect(btc?.markPrice).toBeTypeOf("number");
    expect(btc?.reduceOnly).toBe(false);
  });

  it("normalizes absent optional fields to null", () => {
    const result = parseArmadaMarketListings([
      {
        symbol: "NEW",
        marketId: 999,
        maxLeverage: 10,
        crossMaxLeverage: 9.5,
        reduceOnly: false,
        priceDecimals: 2,
        sizeDecimals: 1,
        minBaseAmount: 0.1,
        minQuoteAmount: 10,
        chartSeries: "mark",
      },
    ]);

    expect(result.markets[0]).toMatchObject({
      symbol: "NEW",
      markPrice: null,
      dailyPriceChange: null,
      imperialFundingRate1hPct: null,
      listedAt: null,
    });
  });

  it("skips malformed entries and duplicates without failing the list", () => {
    const [first] = recordedMarkets.body;
    const result = parseArmadaMarketListings([
      first,
      { symbol: "BROKEN", marketId: "not a number" },
      first,
      "not an object",
    ]);

    expect(result.markets).toHaveLength(1);
    expect(result.rejectedEntries.map((entry) => entry.symbol)).toEqual(["BROKEN", "ETH", null]);
    expect(result.rejectedEntries[1]?.issue).toBe("duplicate symbol");
  });

  it("accepts an empty list (Imperial can be briefly empty after a restart)", () => {
    expect(parseArmadaMarketListings([]).markets).toEqual([]);
  });

  it("throws when the body is not an array", () => {
    expect(() => parseArmadaMarketListings({ markets: [] })).toThrow();
  });
});

describe("haltStatusSchema", () => {
  it("accepts a recorded halt body", () => {
    const body = {
      market: "BTC",
      halted: false,
      haltedSinceMs: null,
      planned: false,
      warehoused: false,
      failover: false,
    };
    expect(haltStatusSchema.parse(body)).toEqual(body);
  });

  it("defaults a missing haltedSinceMs to null and rejects missing flags", () => {
    expect(
      haltStatusSchema.parse({
        market: "SOL",
        halted: true,
        planned: true,
        warehoused: false,
        failover: false,
      }).haltedSinceMs,
    ).toBeNull();
    expect(() => haltStatusSchema.parse({ market: "SOL", halted: true })).toThrow();
  });
});
