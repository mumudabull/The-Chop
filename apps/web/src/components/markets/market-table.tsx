"use client";

// File: apps/web/src/components/markets/market-table.tsx
// Purpose: the All markets table from 768px wide (spec v1 3.1 "All markets tab"): Market, Category (from 1024px),
// Mark, 24h, Funding 1h, Max lev., Status and a Trade link per row. 44px rows, numeric columns right-aligned and
// tabular, header sticky under the 56px top bar with the one hairline it is allowed (passdown 2.3), row hover in
// canvas. Sortable headers are buttons inside the header cells with aria-sort on the cell (spec v1 P1). Rows are
// memoized, so a 2 s price poll re-renders only rows whose prices moved. Every row carries data-market-symbol so
// the halt tracker can check the rows on screen.

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { memo, useRef, type ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";
import { MARKET_LIST_COPY } from "@/lib/interface-copy";
import type { MarketSort, MarketSortKey } from "@/lib/market-list/market-list-filter";
import type { Market } from "@/lib/market-list/market-list-response";
import { useVisibleMarketReporter } from "./market-data-hooks";
import { MarketStatusLabels } from "./market-status-labels";
import {
  categoryName,
  DailyChangeValue,
  FundingValue,
  MarketIdentity,
  MarkPriceValue,
  MaxLeverageValue,
  TradeMarketLink,
} from "./market-values";

export interface MarketTableProps {
  readonly markets: readonly Market[];
  readonly sort: MarketSort;
  readonly onSortChange: (pressedKey: MarketSortKey) => void;
  /** Dims values while they are last-known rather than current (passdown 2.6 error state). */
  readonly isDimmed: boolean;
  /** Joined symbols of the rendered rows; changes whenever the rows do, so visibility tracking re-attaches. */
  readonly rowsSignature: string;
}

const HEADER_CELL_CLASS_NAMES =
  "sticky top-14 z-10 h-9 border-b bg-surface px-3 text-caption font-medium text-ink-muted";

function ariaSortFor(sort: MarketSort, key: MarketSortKey): "ascending" | "descending" | "none" {
  return sort.key === key ? sort.direction : "none";
}

function SortableHeader({
  label,
  sortKey,
  sort,
  onSortChange,
  align,
  className,
}: {
  readonly label: string;
  readonly sortKey: MarketSortKey;
  readonly sort: MarketSort;
  readonly onSortChange: (pressedKey: MarketSortKey) => void;
  readonly align: "left" | "right";
  readonly className?: string;
}) {
  const isActive = sort.key === sortKey;
  const SortIcon = !isActive ? ArrowUpDown : sort.direction === "ascending" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={ariaSortFor(sort, sortKey)}
      className={joinClassNames(
        HEADER_CELL_CLASS_NAMES,
        align === "right" ? "text-right" : "text-left",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => {
          onSortChange(sortKey);
        }}
        title={MARKET_LIST_COPY.sortBy(label)}
        className={joinClassNames(
          "inline-flex items-center gap-1 rounded-chip whitespace-nowrap hover:text-ink",
          isActive && "text-ink",
          align === "right" && "flex-row-reverse",
        )}
      >
        {label}
        <SortIcon
          aria-hidden="true"
          className={joinClassNames("size-3.5", !isActive && "opacity-60")}
          strokeWidth={1.75}
        />
      </button>
    </th>
  );
}

function PlainHeader({
  children,
  align,
  className,
}: {
  readonly children: ReactNode;
  readonly align: "left" | "right";
  readonly className?: string;
}) {
  return (
    <th
      scope="col"
      className={joinClassNames(
        HEADER_CELL_CLASS_NAMES,
        align === "right" ? "text-right" : "text-left",
        className,
      )}
    >
      {children}
    </th>
  );
}

const MarketTableRow = memo(function MarketTableRow({ market }: { readonly market: Market }) {
  return (
    <tr
      data-market-symbol={market.symbol}
      className="h-11 border-b last:border-b-0 hover:bg-canvas"
    >
      <th scope="row" className="px-3 py-1 text-left font-normal">
        <MarketIdentity market={market} />
      </th>
      <td className="hidden px-3 text-table text-ink-muted lg:table-cell">
        {categoryName(market.category)}
      </td>
      <td className="px-3 text-right text-table">
        <MarkPriceValue market={market} />
      </td>
      <td className="px-3 text-right text-table">
        <DailyChangeValue market={market} />
      </td>
      <td className="px-3 text-right text-table">
        <FundingValue market={market} />
      </td>
      <td className="px-3 text-right text-table">
        <MaxLeverageValue market={market} />
      </td>
      <td className="px-3">
        <MarketStatusLabels market={market} />
      </td>
      <td className="px-3 text-right">
        <TradeMarketLink symbol={market.symbol} />
      </td>
    </tr>
  );
});

export function MarketTable({
  markets,
  sort,
  onSortChange,
  isDimmed,
  rowsSignature,
}: MarketTableProps) {
  const tableBodyRef = useRef<HTMLTableSectionElement>(null);
  useVisibleMarketReporter("all-markets-table", tableBodyRef, rowsSignature);

  return (
    <table
      // Last-known prices are shown in muted ink rather than faded with opacity, so they stay above WCAG AA contrast.
      data-last-known={isDimmed ? "true" : undefined}
      className={joinClassNames(
        "w-full border-separate border-spacing-0 text-table",
        isDimmed && "text-ink-muted",
      )}
    >
      <caption className="sr-only">{MARKET_LIST_COPY.tableCaption}</caption>
      <thead>
        <tr>
          <SortableHeader
            label={MARKET_LIST_COPY.columnMarket}
            sortKey="symbol"
            sort={sort}
            onSortChange={onSortChange}
            align="left"
          />
          <SortableHeader
            label={MARKET_LIST_COPY.columnCategory}
            sortKey="category"
            sort={sort}
            onSortChange={onSortChange}
            align="left"
            className="hidden lg:table-cell"
          />
          <PlainHeader align="right">{MARKET_LIST_COPY.columnMark}</PlainHeader>
          <SortableHeader
            label={MARKET_LIST_COPY.column24h}
            sortKey="dailyChange"
            sort={sort}
            onSortChange={onSortChange}
            align="right"
          />
          <SortableHeader
            label={MARKET_LIST_COPY.columnFunding}
            sortKey="funding"
            sort={sort}
            onSortChange={onSortChange}
            align="right"
          />
          <SortableHeader
            label={MARKET_LIST_COPY.columnMaxLeverage}
            sortKey="maxLeverage"
            sort={sort}
            onSortChange={onSortChange}
            align="right"
          />
          <PlainHeader align="left">{MARKET_LIST_COPY.columnStatus}</PlainHeader>
          <PlainHeader align="right">
            <span className="sr-only">{MARKET_LIST_COPY.columnTrade}</span>
          </PlainHeader>
        </tr>
      </thead>
      <tbody ref={tableBodyRef}>
        {markets.map((market) => (
          <MarketTableRow key={market.symbol} market={market} />
        ))}
      </tbody>
    </table>
  );
}
