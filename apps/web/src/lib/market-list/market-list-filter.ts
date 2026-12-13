// File: apps/web/src/lib/market-list/market-list-filter.ts
// Purpose: pure search, category filter and sort for the All markets list and the market picker. Search matches
// symbol and display name, case-insensitive; an exact symbol match is always listed first. The list opens sorted
// by symbol (spec v1 3.1 item 5: never on a "top movers" order); other sorts happen only when a visitor asks.
// Markets chop-api has no category for are filtered under "other" so nothing is hidden or mislabelled.

import { MARKET_CATEGORIES, type Market, type MarketCategory } from "./market-list-response";

/** "all" shows every market; "other" shows markets with no category. */
export type MarketCategoryFilter = "all" | MarketCategory | "other";

export const MARKET_CATEGORY_FILTERS: readonly MarketCategoryFilter[] = [
  "all",
  ...MARKET_CATEGORIES,
  "other",
];

export type MarketSortKey = "symbol" | "category" | "dailyChange" | "funding" | "maxLeverage";

export type SortDirection = "ascending" | "descending";

export interface MarketSort {
  readonly key: MarketSortKey;
  readonly direction: SortDirection;
}

export const DEFAULT_MARKET_SORT: MarketSort = { key: "symbol", direction: "ascending" };

/** Longest search text kept; anything longer cannot match a symbol or name. */
export const MAXIMUM_SEARCH_LENGTH = 64;

/** Lowercases and trims; collapses inner whitespace so "s&p  500" matches "S&P 500". */
export function normalizeSearchText(rawQuery: string): string {
  return rawQuery.slice(0, MAXIMUM_SEARCH_LENGTH).trim().replace(/\s+/g, " ").toLowerCase();
}

export function marketMatchesCategory(
  market: Pick<Market, "category">,
  filter: MarketCategoryFilter,
): boolean {
  if (filter === "all") {
    return true;
  }
  if (filter === "other") {
    return market.category === null;
  }
  return market.category === filter;
}

export function marketMatchesSearch(
  market: Pick<Market, "symbol" | "displayName">,
  normalizedQuery: string,
): boolean {
  if (normalizedQuery === "") {
    return true;
  }
  if (market.symbol.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  return market.displayName?.toLowerCase().includes(normalizedQuery) ?? false;
}

/** How many markets each category filter would show, for chip counts. "all" counts everything. */
export function countMarketsByCategory(
  markets: readonly Pick<Market, "category">[],
): Readonly<Record<MarketCategoryFilter, number>> {
  const counts: Record<MarketCategoryFilter, number> = {
    all: markets.length,
    crypto: 0,
    equities: 0,
    commodities: 0,
    fx: 0,
    rates: 0,
    pre_ipo: 0,
    other: 0,
  };
  for (const market of markets) {
    counts[market.category ?? "other"] += 1;
  }
  return counts;
}

function compareSymbols(first: Market, second: Market): number {
  return first.symbol < second.symbol ? -1 : first.symbol > second.symbol ? 1 : 0;
}

/** Nulls always sort last whatever the direction, so missing data never tops a list. */
function compareNullableNumbers(
  first: number | null,
  second: number | null,
  direction: SortDirection,
): number {
  if (first === null && second === null) {
    return 0;
  }
  if (first === null) {
    return 1;
  }
  if (second === null) {
    return -1;
  }
  return direction === "ascending" ? first - second : second - first;
}

const CATEGORY_ORDER: ReadonlyMap<MarketCategory, number> = new Map(
  MARKET_CATEGORIES.map((category, index) => [category, index]),
);

function compareMarkets(first: Market, second: Market, sort: MarketSort): number {
  let comparison: number;
  switch (sort.key) {
    case "symbol":
      comparison =
        sort.direction === "ascending"
          ? compareSymbols(first, second)
          : compareSymbols(second, first);
      break;
    case "category":
      comparison = compareNullableNumbers(
        first.category === null ? null : (CATEGORY_ORDER.get(first.category) ?? null),
        second.category === null ? null : (CATEGORY_ORDER.get(second.category) ?? null),
        sort.direction,
      );
      break;
    case "dailyChange":
      comparison = compareNullableNumbers(
        first.dailyPriceChangePercent,
        second.dailyPriceChangePercent,
        sort.direction,
      );
      break;
    case "funding":
      comparison = compareNullableNumbers(
        first.fundingRateHourlyPercent,
        second.fundingRateHourlyPercent,
        sort.direction,
      );
      break;
    case "maxLeverage":
      comparison = compareNullableNumbers(first.maxLeverage, second.maxLeverage, sort.direction);
      break;
  }
  // Ties fall back to symbol order so the list never reshuffles between polls.
  return comparison !== 0 ? comparison : compareSymbols(first, second);
}

export interface MarketListQuery {
  readonly search: string;
  readonly category: MarketCategoryFilter;
  readonly sort: MarketSort;
}

/** Applies search, category and sort. An exact symbol match for the search is moved to the top. */
export function selectMarkets(markets: readonly Market[], query: MarketListQuery): Market[] {
  const normalizedQuery = normalizeSearchText(query.search);
  const selected = markets.filter(
    (market) =>
      marketMatchesCategory(market, query.category) && marketMatchesSearch(market, normalizedQuery),
  );
  selected.sort((first, second) => compareMarkets(first, second, query.sort));
  if (normalizedQuery !== "") {
    const exactIndex = selected.findIndex(
      (market) => market.symbol.toLowerCase() === normalizedQuery,
    );
    if (exactIndex > 0) {
      const [exactMatch] = selected.splice(exactIndex, 1);
      if (exactMatch !== undefined) {
        selected.unshift(exactMatch);
      }
    }
  }
  return selected;
}

/** Next sort when a column header is pressed: a new column starts in its natural direction, the same one flips. */
export function nextMarketSort(current: MarketSort, pressedKey: MarketSortKey): MarketSort {
  if (current.key === pressedKey) {
    return {
      key: pressedKey,
      direction: current.direction === "ascending" ? "descending" : "ascending",
    };
  }
  // Text columns start A to Z; numeric columns start highest first.
  const naturalDirection: SortDirection =
    pressedKey === "symbol" || pressedKey === "category" ? "ascending" : "descending";
  return { key: pressedKey, direction: naturalDirection };
}

/** Reads a category filter from a URL value, falling back to "all" for anything unknown. */
export function parseCategoryFilter(rawValue: string | null): MarketCategoryFilter {
  return MARKET_CATEGORY_FILTERS.find((filter) => filter === rawValue) ?? "all";
}
