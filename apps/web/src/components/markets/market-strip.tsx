"use client";

// File: apps/web/src/components/markets/market-strip.tsx
// Purpose: the MarketChip strip at the top of the trade screen (passdown 2.4 b: "(BTC) (SOL) (ETH) | (SPY) (QQQ)
// (NVDA) (TSLA) | All markets v"; 2.5 MarketChip, MarketStrip). Seven static chips link to the CHOP Index markets in
// two groups, the current market is marked with aria-current and the accent fill, a market outside the seven gets
// its own current chip, and "All markets" opens the market picker over the full live list. On phones the chips
// scroll sideways inside themselves with snap points (passdown 2.4 b phone wireframe) while "All markets" stays
// pinned at the end. Once the market list has loaded,
// a symbol Imperial does not list gets a notice instead of a silent placeholder.

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/banner";
import { joinClassNames } from "@/lib/class-names";
import { MARKET_LIST_COPY } from "@/lib/interface-copy";
import {
  CHOP_INDEX_MARKET_GROUPS,
  CHOP_INDEX_MARKET_SYMBOLS,
} from "@/lib/market-list/chop-index-markets";
import { buildTradePath } from "@/lib/navigation";
import { useHaltTracking, useMarketList } from "./market-data-hooks";
import { MarketPicker } from "./market-picker";

export interface MarketStripProps {
  /** The market the trade screen shows, upper-case. */
  readonly currentSymbol: string;
}

const STRIP_CHIP_CLASS_NAMES =
  "inline-flex h-11 shrink-0 snap-start items-center rounded-chip border px-3 text-body font-medium whitespace-nowrap transition-colors duration-150 lg:h-8";

function MarketChipLink({
  symbol,
  isCurrent,
}: {
  readonly symbol: string;
  readonly isCurrent: boolean;
}) {
  return (
    <Link
      href={buildTradePath(symbol)}
      aria-current={isCurrent ? "page" : undefined}
      className={joinClassNames(
        STRIP_CHIP_CLASS_NAMES,
        isCurrent
          ? "border-accent bg-accent text-white"
          : "border-ink-muted bg-surface text-ink hover:bg-canvas",
      )}
    >
      {symbol}
    </Link>
  );
}

export function MarketStrip({ currentSymbol }: MarketStripProps) {
  const { snapshot, retry } = useMarketList();
  // Keeps halt checks available for the picker's results while the strip is mounted.
  useHaltTracking();
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const chipScrollerRef = useRef<HTMLDivElement>(null);
  const isCurrentInStrip = CHOP_INDEX_MARKET_SYMBOLS.includes(currentSymbol);
  const isCurrentUnlisted =
    snapshot.markets !== null &&
    snapshot.markets.length > 0 &&
    !snapshot.markets.some((market) => market.symbol === currentSymbol);

  // On narrow screens the current chip can sit off to the right; bring it into view without moving the page.
  useEffect(() => {
    const scroller = chipScrollerRef.current;
    const currentChip = scroller?.querySelector<HTMLElement>('[aria-current="page"]');
    if (scroller === null || currentChip === null || currentChip === undefined) {
      return;
    }
    const chipLeft = currentChip.offsetLeft;
    const chipRight = chipLeft + currentChip.offsetWidth;
    const isFullyVisible =
      chipLeft >= scroller.scrollLeft && chipRight <= scroller.scrollLeft + scroller.clientWidth;
    if (!isFullyVisible) {
      // Chips snap by their start edge, so line the current chip up with the row's left padding (a snap point).
      scroller.scrollLeft = chipLeft - Number.parseFloat(getComputedStyle(scroller).paddingLeft);
    }
  }, [currentSymbol]);

  return (
    <div className="border-b bg-surface">
      <nav
        aria-label={MARKET_LIST_COPY.stripLabel}
        // Full width with the top bar's gutters, so the chips line up under the wordmark (passdown 2.4 b skeleton).
        className="flex w-full items-center gap-2 py-2 pr-4 lg:pr-6"
      >
        {/* Only the chips scroll sideways; `relative` keeps off-screen chips from widening the page. */}
        <div
          ref={chipScrollerRef}
          className="relative flex min-w-0 flex-1 snap-x scroll-pl-4 items-center gap-2 overflow-x-auto pl-4 lg:scroll-pl-6 lg:pl-6"
        >
          <ul
            aria-label={MARKET_LIST_COPY.stripChopGroupLabel}
            className="flex shrink-0 items-center gap-2"
          >
            {CHOP_INDEX_MARKET_GROUPS.map((group, groupIndex) => (
              <Fragment key={group.join("-")}>
                {groupIndex > 0 ? (
                  <li aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-hairline" />
                ) : null}
                {group.map((symbol) => (
                  <li key={symbol} className="shrink-0">
                    <MarketChipLink symbol={symbol} isCurrent={symbol === currentSymbol} />
                  </li>
                ))}
              </Fragment>
            ))}
          </ul>
          {!isCurrentInStrip ? (
            <>
              <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-hairline" />
              <span className="shrink-0">
                <span className="sr-only">{`${MARKET_LIST_COPY.currentMarket}: `}</span>
                <MarketChipLink symbol={currentSymbol} isCurrent />
              </span>
            </>
          ) : null}
        </div>
        {/* Pinned outside the scrolling row so the full list is always one tap away on phones. */}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={isPickerOpen}
          onClick={() => {
            setIsPickerOpen(true);
          }}
          className={joinClassNames(
            STRIP_CHIP_CLASS_NAMES,
            "gap-1 border-ink-muted bg-surface text-ink hover:bg-canvas",
          )}
        >
          {MARKET_LIST_COPY.allMarketsButton}
          <ChevronDown aria-hidden="true" className="size-4" strokeWidth={1.75} />
        </button>
      </nav>
      {isCurrentUnlisted ? (
        <div className="w-full px-4 pb-3 lg:px-6">
          <Banner tone="notice" title={MARKET_LIST_COPY.notListedTitle(currentSymbol)}>
            {MARKET_LIST_COPY.notListedBody}
          </Banner>
        </div>
      ) : null}
      <MarketPicker
        isOpen={isPickerOpen}
        onOpenChange={setIsPickerOpen}
        snapshot={snapshot}
        onRetry={retry}
        currentSymbol={currentSymbol}
      />
    </div>
  );
}
