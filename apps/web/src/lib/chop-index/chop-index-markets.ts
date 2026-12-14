// File: apps/web/src/lib/chop-index/chop-index-markets.ts
// Purpose: the seven markets the Snibbu CHOP Index tracks (plan section 1), their basket, and the Pyth
// Benchmarks symbol each one's daily candles come from. One price source per market, kept fixed, as plan
// section 5.1 asks, so a market's score history never mixes two series.

/** The two halves of the headline index. Each half is also shown as its own basket score. */
export type ChopBasketId = "crypto" | "stocks";

export interface ChopIndexMarket {
  /** Imperial market symbol, also used in /trade/[symbol] links. */
  readonly symbol: string;
  /** Plain name shown under the symbol. */
  readonly displayName: string;
  readonly basket: ChopBasketId;
  /**
   * True for markets that trade every UTC day (crypto). Their daily series must have no missing days:
   * a gap would silently join two non-adjacent days into one true range and one streak. Stock markets
   * skip weekends and holidays by design, so they are not checked this way.
   */
  readonly tradesEveryDay: boolean;
  /**
   * Pyth Benchmarks TradingView-shim symbol for the market's daily candles. [Assumption] Pyth's spot
   * reference price is the series the owner planned (plan section 5.1); Imperial's API lists no candles
   * path, so Imperial mark candles cannot be used yet.
   */
  readonly pythSymbol: string;
}

export const CHOP_INDEX_MARKETS: readonly ChopIndexMarket[] = [
  {
    symbol: "BTC",
    displayName: "Bitcoin",
    basket: "crypto",
    tradesEveryDay: true,
    pythSymbol: "Crypto.BTC/USD",
  },
  {
    symbol: "ETH",
    displayName: "Ether",
    basket: "crypto",
    tradesEveryDay: true,
    pythSymbol: "Crypto.ETH/USD",
  },
  {
    symbol: "SOL",
    displayName: "Solana",
    basket: "crypto",
    tradesEveryDay: true,
    pythSymbol: "Crypto.SOL/USD",
  },
  {
    symbol: "SPY",
    displayName: "S&P 500 ETF",
    basket: "stocks",
    tradesEveryDay: false,
    pythSymbol: "Equity.US.SPY/USD",
  },
  {
    symbol: "QQQ",
    displayName: "Nasdaq 100 ETF",
    basket: "stocks",
    tradesEveryDay: false,
    pythSymbol: "Equity.US.QQQ/USD",
  },
  {
    symbol: "NVDA",
    displayName: "Nvidia",
    basket: "stocks",
    tradesEveryDay: false,
    pythSymbol: "Equity.US.NVDA/USD",
  },
  {
    symbol: "TSLA",
    displayName: "Tesla",
    basket: "stocks",
    tradesEveryDay: false,
    pythSymbol: "Equity.US.TSLA/USD",
  },
];

export interface ChopBasketDefinition {
  readonly id: ChopBasketId;
  readonly displayName: string;
  /** Share of the headline index. The two halves are equal (plan section 1). */
  readonly headlineWeight: number;
}

export const CHOP_BASKETS: Readonly<Record<ChopBasketId, ChopBasketDefinition>> = {
  crypto: { id: "crypto", displayName: "Crypto basket", headlineWeight: 0.5 },
  stocks: { id: "stocks", displayName: "Stocks basket", headlineWeight: 0.5 },
};

export const CHOP_BASKET_DISPLAY_ORDER: readonly ChopBasketId[] = ["crypto", "stocks"];
