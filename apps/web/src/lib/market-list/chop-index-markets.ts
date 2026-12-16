// File: apps/web/src/lib/market-list/chop-index-markets.ts
// Purpose: the seven CHOP Index markets (plan section 6) in the order the MarketChip strip shows them (passdown 2.4 b
// wireframe: crypto BTC, SOL, ETH, then stocks SPY, QQQ, NVDA, TSLA). A product choice, kept in one place so the
// strip and the later CHOP board (T9) agree.

export const CHOP_INDEX_MARKET_GROUPS: readonly (readonly string[])[] = [
  ["BTC", "SOL", "ETH"],
  ["SPY", "QQQ", "NVDA", "TSLA"],
];

export const CHOP_INDEX_MARKET_SYMBOLS: readonly string[] = CHOP_INDEX_MARKET_GROUPS.flat();
