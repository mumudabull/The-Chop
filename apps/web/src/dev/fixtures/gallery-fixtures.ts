// File: apps/web/src/dev/fixtures/gallery-fixtures.ts
// Purpose: fixed, clearly labelled sample values that let the /dev/ui gallery render every state from
// passdown 2.6 without a network. DEVELOPMENT ONLY: an ESLint rule (eslint.dev-boundary.js) blocks imports
// of this folder from production code, the /dev/ui route only exists under `next dev`, and the post-build
// check (scripts/verify-build-excludes-dev.mjs) fails the build if the sentinel below reaches the output.
// These are not market data and must never be shown as such. No contract address appears here.

import type { RegimeLabel } from "@/lib/regimes";

/**
 * Unique marker rendered by the gallery. If this string is ever found in the production build output,
 * fixtures leaked into production and the build fails.
 */
export const DEV_FIXTURE_SENTINEL = "chop-dev-fixture-sentinel-5d1e9b";

/** One fixed instant used for every "as of" and "updated" label, so gallery renders are deterministic. */
export const FIXTURE_AS_OF_MS = Date.UTC(2026, 11, 13, 6, 5, 9);

/** Seconds used in rate-limit and stale-price countdown copy. */
export const FIXTURE_RETRY_SECONDS = 12;
export const FIXTURE_PRICE_DELAY_SECONDS = 9;
export const FIXTURE_QUOTE_SECONDS_REMAINING = 17;

export interface FixtureMarketRow {
  readonly symbol: string;
  readonly chopScore: number;
  readonly regime: RegimeLabel;
  readonly streakDays: number;
  readonly markPrice: number;
  readonly priceFractionDigits: number;
  readonly changePercent24h: number;
  readonly fundingPercent: number;
  readonly isMarketClosed: boolean;
}

/** The seven plan markets with illustrative values for layout only. */
export const FIXTURE_MARKET_ROWS: readonly FixtureMarketRow[] = [
  {
    symbol: "BTC",
    chopScore: 63.1,
    regime: "snibbu",
    streakDays: 25,
    markPrice: 64210.5,
    priceFractionDigits: 1,
    changePercent24h: 1.2,
    fundingPercent: 0.001,
    isMarketClosed: false,
  },
  {
    symbol: "ETH",
    chopScore: 47.8,
    regime: "mumu",
    streakDays: 4,
    markPrice: 3412.25,
    priceFractionDigits: 2,
    changePercent24h: 2.41,
    fundingPercent: 0.004,
    isMarketClosed: false,
  },
  {
    symbol: "SOL",
    chopScore: 41.2,
    regime: "bobo",
    streakDays: 2,
    markPrice: 182.37,
    priceFractionDigits: 2,
    changePercent24h: -3.08,
    fundingPercent: -0.002,
    isMarketClosed: false,
  },
  {
    symbol: "SPY",
    chopScore: 66.4,
    regime: "snibbu",
    streakDays: 11,
    markPrice: 601.12,
    priceFractionDigits: 2,
    changePercent24h: 0.12,
    fundingPercent: 0.0,
    isMarketClosed: true,
  },
  {
    symbol: "QQQ",
    chopScore: 55.0,
    regime: "snibbu",
    streakDays: 7,
    markPrice: 522.9,
    priceFractionDigits: 2,
    changePercent24h: -0.35,
    fundingPercent: 0.001,
    isMarketClosed: true,
  },
  {
    symbol: "NVDA",
    chopScore: 38.9,
    regime: "dodo",
    streakDays: 1,
    markPrice: 141.66,
    priceFractionDigits: 2,
    changePercent24h: -7.9,
    fundingPercent: -0.006,
    isMarketClosed: true,
  },
  {
    symbol: "TSLA",
    chopScore: 44.6,
    regime: "mumu",
    streakDays: 3,
    markPrice: 352.48,
    priceFractionDigits: 2,
    changePercent24h: 1.77,
    fundingPercent: 0.003,
    isMarketClosed: true,
  },
];

export interface FixturePositionRow {
  readonly symbol: string;
  readonly side: "Long" | "Short";
  readonly sizeUsdc: number;
  readonly collateralUsdc: number;
  readonly entryPrice: number;
  readonly markPrice: number;
  readonly liquidationPrice: number;
  readonly distanceToLiquidationPercent: number;
  readonly unrealisedPnlUsdc: number;
  readonly ifClosedNowUsdc: number;
  readonly priceFractionDigits: number;
}

export const FIXTURE_POSITION_ROWS: readonly FixturePositionRow[] = [
  {
    symbol: "BTC",
    side: "Long",
    sizeUsdc: 2000,
    collateralUsdc: 1000,
    entryPrice: 64215.0,
    markPrice: 64210.5,
    liquidationPrice: 58420.0,
    distanceToLiquidationPercent: -9.02,
    unrealisedPnlUsdc: -0.14,
    ifClosedNowUsdc: -0.74,
    priceFractionDigits: 1,
  },
  {
    symbol: "ETH",
    side: "Short",
    sizeUsdc: 750,
    collateralUsdc: 250,
    entryPrice: 3450.1,
    markPrice: 3412.25,
    liquidationPrice: 4511.8,
    distanceToLiquidationPercent: 32.22,
    unrealisedPnlUsdc: 8.23,
    ifClosedNowUsdc: 8.0,
    priceFractionDigits: 2,
  },
];

export interface FixtureOrderRow {
  readonly symbol: string;
  readonly orderType: "Limit" | "Take profit" | "Stop loss";
  readonly side: "Long" | "Short";
  readonly price: number;
  readonly sizeUsdc: number;
  readonly status: "Resting";
  readonly priceFractionDigits: number;
}

export const FIXTURE_ORDER_ROWS: readonly FixtureOrderRow[] = [
  {
    symbol: "SOL",
    orderType: "Limit",
    side: "Long",
    price: 175.0,
    sizeUsdc: 300,
    status: "Resting",
    priceFractionDigits: 2,
  },
];

export interface FixtureTransparencyRow {
  readonly item: string;
  readonly source: string;
  readonly isSourceAvailable: boolean;
}

export const FIXTURE_TRANSPARENCY_ROWS: readonly FixtureTransparencyRow[] = [
  { item: "Builder fee accrued", source: "Imperial builder summary", isSourceAvailable: true },
  { item: "Market prices", source: "Imperial market data via chop-api", isSourceAvailable: true },
  { item: "Shell Points ledger", source: "The Chop ledger", isSourceAvailable: false },
];

/** Placeholder text shown where Imperial's verbatim refusal or builder error would appear. */
export const FIXTURE_VERBATIM_ERROR_TEXT =
  "Fixture text standing in for Imperial's verbatim message. Real messages are shown byte for byte.";

/**
 * Wallet sign-in specimens (T4). The address is a made-up base58 string of the right length, not a real wallet,
 * and the message only shows the layout of Imperial's sign-in text.
 */
export const FIXTURE_WALLET_ADDRESS = "Fx7c1RjQdKe3TnVbWmPq5sYh9LzA2uGk4oNiE8DwXrCt";
export const FIXTURE_SIGN_IN_MESSAGE = `imperial:mobile-connect:${FIXTURE_WALLET_ADDRESS}:1797148800000`;
export const FIXTURE_WALLET_OPTIONS = [
  { id: "Phantom", name: "Phantom", iconDataUri: null },
  { id: "Solflare", name: "Solflare", iconDataUri: null },
  { id: "Backpack", name: "Backpack", iconDataUri: null },
] as const;
/** 1,250.50 USDC idle across profiles, in 6-decimal base units. */
export const FIXTURE_IDLE_USDC_BASE_UNITS = 1_250_500_000;
