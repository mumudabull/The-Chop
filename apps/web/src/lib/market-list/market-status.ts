// File: apps/web/src/lib/market-list/market-status.ts
// Purpose: turns a market's reduce-only flag (from the market list) and its halt check (from the halt tracker)
// into what the Status column shows: zero or more status labels (Halted, Maintenance, Backup liquidity, Reduce
// only) and, when there is none, whether the market was checked and found clear, is being checked, or has not been
// checked. "Market closed" is deliberately absent: Imperial refuses market orders on TradFi markets whose book has
// drifted while the underlying is shut, but publishes no flag for it (docs.imperial.trade/trading/markets), so
// nothing here may claim a market is open or closed.

import type { HaltCheckEntry } from "./halt-status-tracker";
import type { Market } from "./market-list-response";

export type MarketStatusLabel = "halted" | "maintenance" | "backup_liquidity" | "reduce_only";

/** What the status cell says when no label applies. */
export type HaltCheckSummary = "clear" | "checking" | "not_checked";

export interface MarketStatusView {
  /** Labels to show, most severe first. */
  readonly labels: readonly MarketStatusLabel[];
  /** True when Imperial keeps filling orders up to a limit during the halt (its "warehoused" flag). */
  readonly isHaltWithLimitedFills: boolean;
  /** Meaningful when labels is empty, or holds only reduce_only. */
  readonly haltCheck: HaltCheckSummary;
  /** True when the halt answer shown is an earlier one chop-api served because a fresh check failed. */
  readonly isStaleHaltAnswer: boolean;
}

/**
 * Severity order: a halt stops new orders; announced maintenance may; backup liquidity and reduce-only change how
 * a market trades but it stays open.
 */
export function describeMarketStatus(
  market: Pick<Market, "reduceOnly">,
  haltEntry: HaltCheckEntry | undefined,
): MarketStatusView {
  const labels: MarketStatusLabel[] = [];
  const halt = haltEntry?.halt ?? null;
  if (halt !== null) {
    if (halt.halted) {
      labels.push("halted");
    } else if (halt.planned) {
      // Imperial shows announced halts ahead of time; before it starts this reads as planned maintenance.
      labels.push("maintenance");
    }
    if (halt.failover) {
      labels.push("backup_liquidity");
    }
  }
  if (market.reduceOnly) {
    labels.push("reduce_only");
  }

  let haltCheck: HaltCheckSummary;
  if (halt !== null) {
    haltCheck = "clear";
  } else if (haltEntry?.state === "checking") {
    haltCheck = "checking";
  } else {
    haltCheck = "not_checked";
  }

  return {
    labels,
    isHaltWithLimitedFills: halt !== null && halt.halted && halt.warehoused,
    haltCheck,
    isStaleHaltAnswer: halt?.stale ?? false,
  };
}
