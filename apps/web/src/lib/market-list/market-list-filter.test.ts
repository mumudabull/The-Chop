// File: apps/web/src/lib/market-list/market-list-filter.test.ts
// Purpose: checks search (symbol and name, case-insensitive, exact symbol first), category filters including
// "other" for uncategorized markets, chip counts, sorting with nulls last and symbol tie-breaks, header sort
// toggling, and URL category parsing.

import { describe, expect, it } from "vitest";
import {
  countMarketsByCategory,
  DEFAULT_MARKET_SORT,
  nextMarketSort,
  normalizeSearchText,
  parseCategoryFilter,
  selectMarkets,
} from "./market-list-filter";
import { buildMarket } from "./market-list-test-support";

const MARKETS = [
  buildMarket("BTC", { displayName: "Bitcoin", dailyPriceChangePercent: 1.2, maxLeverage: 232.46 }),
  buildMarket("XAU", {
    category: "commodities",
    displayName: "Gold",
    dailyPriceChangePercent: -0.4,
    maxLeverage: 99,
  }),
  buildMarket("PAXG", {
    displayName: "PAX Gold",
    dailyPriceChangePercent: null,
    maxLeverage: 24.93,
  }),
  buildMarket("AAPL", {
    category: "equities",
    displayName: "Apple",
    dailyPriceChangePercent: 0.3,
    maxLeverage: 49.75,
  }),
  buildMarket("H100", { category: null, displayName: null, dailyPriceChangePercent: 2 }),
  buildMarket("1000BONK", { displayName: "Bonk (1,000)", dailyPriceChangePercent: -3 }),
];

function symbols(markets: readonly { symbol: string }[]): string[] {
  return markets.map((market) => market.symbol);
}

describe("market list filter", () => {
  it("opens in symbol order with every market", () => {
    expect(
      symbols(selectMarkets(MARKETS, { search: "", category: "all", sort: DEFAULT_MARKET_SORT })),
    ).toEqual(["1000BONK", "AAPL", "BTC", "H100", "PAXG", "XAU"]);
  });

  it("searches symbol and name, case-insensitive, with an exact symbol first", () => {
    expect(
      symbols(
        selectMarkets(MARKETS, { search: "gold", category: "all", sort: DEFAULT_MARKET_SORT }),
      ),
    ).toEqual(["PAXG", "XAU"]);
    expect(
      symbols(
        selectMarkets(MARKETS, { search: " xau ", category: "all", sort: DEFAULT_MARKET_SORT }),
      ),
    ).toEqual(["XAU"]);
    expect(
      symbols(selectMarkets(MARKETS, { search: "b", category: "all", sort: DEFAULT_MARKET_SORT })),
    ).toEqual(["1000BONK", "BTC"]);
    expect(
      symbols(
        selectMarkets(MARKETS, {
          search: "btc",
          category: "all",
          sort: { key: "dailyChange", direction: "ascending" },
        }),
      )[0],
    ).toBe("BTC");
  });

  it("filters by category and shows uncategorized markets under other", () => {
    expect(
      symbols(
        selectMarkets(MARKETS, { search: "", category: "crypto", sort: DEFAULT_MARKET_SORT }),
      ),
    ).toEqual(["1000BONK", "BTC", "PAXG"]);
    expect(
      symbols(selectMarkets(MARKETS, { search: "", category: "other", sort: DEFAULT_MARKET_SORT })),
    ).toEqual(["H100"]);
  });

  it("counts markets per chip", () => {
    expect(countMarketsByCategory(MARKETS)).toEqual({
      all: 6,
      crypto: 3,
      equities: 1,
      commodities: 1,
      fx: 0,
      rates: 0,
      pre_ipo: 0,
      other: 1,
    });
  });

  it("sorts numbers with missing values last in either direction", () => {
    const descending = selectMarkets(MARKETS, {
      search: "",
      category: "all",
      sort: { key: "dailyChange", direction: "descending" },
    });
    expect(symbols(descending)).toEqual(["H100", "BTC", "AAPL", "XAU", "1000BONK", "PAXG"]);
    const ascending = selectMarkets(MARKETS, {
      search: "",
      category: "all",
      sort: { key: "dailyChange", direction: "ascending" },
    });
    expect(symbols(ascending).at(-1)).toBe("PAXG");
  });

  it("toggles direction on the same header and starts numbers highest first", () => {
    expect(nextMarketSort(DEFAULT_MARKET_SORT, "symbol")).toEqual({
      key: "symbol",
      direction: "descending",
    });
    expect(nextMarketSort(DEFAULT_MARKET_SORT, "maxLeverage")).toEqual({
      key: "maxLeverage",
      direction: "descending",
    });
    expect(nextMarketSort(DEFAULT_MARKET_SORT, "category")).toEqual({
      key: "category",
      direction: "ascending",
    });
  });

  it("normalizes search text and parses category values from the URL", () => {
    expect(normalizeSearchText("  S&P   500 ")).toBe("s&p 500");
    expect(parseCategoryFilter("fx")).toBe("fx");
    expect(parseCategoryFilter("pre_ipo")).toBe("pre_ipo");
    expect(parseCategoryFilter("nonsense")).toBe("all");
    expect(parseCategoryFilter(null)).toBe("all");
  });
});
