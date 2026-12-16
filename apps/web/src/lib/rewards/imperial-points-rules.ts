// File: apps/web/src/lib/rewards/imperial-points-rules.ts
// Purpose: Imperial's published points facts that the Rewards screen quotes: the rank ladder and the link to the
// source page. Read from docs.imperial.trade/imperial/points-and-referrals on 2026-12-15. These are Imperial's
// rules, not The Chop's; the screen always shows the read date and the link, and never computes a user's points
// or rank from them (the user's total comes from Imperial through chop-api).

/** Imperial's Points & Referrals docs page, linked from the Rewards screen. */
export const IMPERIAL_POINTS_DOCS_URL = "https://docs.imperial.trade/imperial/points-and-referrals";

export interface ImperialRank {
  readonly name: string;
  /** Season points needed to reach the rank. */
  readonly seasonPointsThreshold: number;
  /** Added to the trader's multiplier, for example 0.05 for +0.05x. Zero for the starting rank. */
  readonly boostMultiplier: number;
}

/** Imperial's ranks, lowest first, as published on 2026-12-15. */
export const IMPERIAL_RANKS: readonly ImperialRank[] = [
  { name: "Freeman", seasonPointsThreshold: 0, boostMultiplier: 0 },
  { name: "Plebeian", seasonPointsThreshold: 100, boostMultiplier: 0.05 },
  { name: "Merchant", seasonPointsThreshold: 500, boostMultiplier: 0.15 },
  { name: "Equestrian", seasonPointsThreshold: 2_500, boostMultiplier: 0.2 },
  { name: "Patrician", seasonPointsThreshold: 10_000, boostMultiplier: 0.4 },
  { name: "Senator", seasonPointsThreshold: 25_000, boostMultiplier: 0.65 },
  { name: "Emperor", seasonPointsThreshold: 50_000, boostMultiplier: 1 },
];

/** "+0.05x" style label for a boost; the caller shows its own word for no boost. */
export function formatBoostMultiplier(boostMultiplier: number): string {
  if (!Number.isFinite(boostMultiplier) || boostMultiplier < 0) {
    throw new RangeError(
      `formatBoostMultiplier needs a non-negative number, got ${String(boostMultiplier)}`,
    );
  }
  return `+${boostMultiplier.toFixed(2)}x`;
}
