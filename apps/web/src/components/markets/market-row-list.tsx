"use client";

// File: apps/web/src/components/markets/market-row-list.tsx
// Purpose: the All markets list under 768px wide (spec v1 3.1, mobile): one 64px two-line row per market, symbol,
// name and status on line one, mark price and 24h change on line two, and a 44px Trade link as the tap target. The
// row itself is not a link, so scrolling never opens a market by accident. Rows are memoized and carry
// data-market-symbol for the halt tracker.

import { memo, useRef } from "react";
import { joinClassNames } from "@/lib/class-names";
import { MARKET_LIST_COPY } from "@/lib/interface-copy";
import type { Market } from "@/lib/market-list/market-list-response";
import { useVisibleMarketReporter } from "./market-data-hooks";
import { MarketStatusLabels } from "./market-status-labels";
import { DailyChangeValue, MarketIdentity, MarkPriceValue, TradeMarketLink } from "./market-values";

export interface MarketRowListProps {
  readonly markets: readonly Market[];
  readonly isDimmed: boolean;
  readonly rowsSignature: string;
}

const MarketRow = memo(function MarketRow({ market }: { readonly market: Market }) {
  return (
    <li
      data-market-symbol={market.symbol}
      className="flex min-h-16 items-center gap-3 border-b px-3 py-2 last:border-b-0"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <MarketIdentity market={market} layout="inline" />
          <MarketStatusLabels market={market} align="end" className="shrink-0" />
        </div>
        <div className="flex items-baseline justify-between gap-2 text-table">
          <MarkPriceValue market={market} />
          <span className="flex items-baseline gap-1">
            <span className="text-caption text-ink-muted">{MARKET_LIST_COPY.column24h}</span>
            <DailyChangeValue market={market} />
          </span>
        </div>
      </div>
      <TradeMarketLink symbol={market.symbol} className="h-11 md:h-11" />
    </li>
  );
});

export function MarketRowList({ markets, isDimmed, rowsSignature }: MarketRowListProps) {
  const listRef = useRef<HTMLUListElement>(null);
  useVisibleMarketReporter("all-markets-rows", listRef, rowsSignature);
  return (
    <ul
      ref={listRef}
      aria-label={MARKET_LIST_COPY.sectionTitle}
      // Last-known prices are shown in muted ink rather than faded with opacity, so they stay above WCAG AA contrast.
      data-last-known={isDimmed ? "true" : undefined}
      className={joinClassNames(isDimmed && "text-ink-muted")}
    >
      {markets.map((market) => (
        <MarketRow key={market.symbol} market={market} />
      ))}
    </ul>
  );
}
