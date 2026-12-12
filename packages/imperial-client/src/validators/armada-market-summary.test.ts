// File: packages/imperial-client/src/validators/armada-market-summary.test.ts
// Purpose: checks the market-summary validator against a recorded real Imperial response and malformed input.

import { describe, expect, it } from "vitest";
import recordedMarkets from "../test-support/recorded-armada-markets.json" with { type: "json" };
import { armadaMarketSummaryListSchema } from "./armada-market-summary.js";

describe("armadaMarketSummaryListSchema", () => {
  it("accepts a recorded Imperial response and keeps only the checked fields", () => {
    const summaries = armadaMarketSummaryListSchema.parse(recordedMarkets.body);

    expect(summaries).toEqual([
      { symbol: "ETH", maxLeverage: 99, reduceOnly: false },
      { symbol: "BTC", maxLeverage: 232.46, reduceOnly: false },
      { symbol: "1000TOSHI", maxLeverage: 3.0003000300030003, reduceOnly: true },
    ]);
  });

  it("accepts the briefly empty list the spec allows after a restart", () => {
    expect(armadaMarketSummaryListSchema.parse([])).toEqual([]);
  });

  it.each([
    ["a missing maxLeverage", [{ symbol: "BTC", reduceOnly: false }]],
    ["a string maxLeverage", [{ symbol: "BTC", maxLeverage: "10", reduceOnly: false }]],
    ["a negative maxLeverage", [{ symbol: "BTC", maxLeverage: -1, reduceOnly: false }]],
    ["an empty symbol", [{ symbol: "", maxLeverage: 10, reduceOnly: false }]],
    ["an object instead of a list", { markets: [] }],
  ])("rejects %s", (_description, input) => {
    expect(armadaMarketSummaryListSchema.safeParse(input).success).toBe(false);
  });
});
