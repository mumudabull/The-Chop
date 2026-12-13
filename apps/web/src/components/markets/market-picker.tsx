"use client";

// File: apps/web/src/components/markets/market-picker.tsx
// Purpose: the "All markets" chooser opened from the MarketChip strip (passdown 2.5 MarketChip/MarketStrip "7 static
// chips plus All markets combobox"; spec v1 3.2 market selector). A modal Dialog from 768px and a BottomSheet on
// phones, built on the U0 primitives, so focus is trapped, Escape closes it and focus returns to the opener. It holds
// the same search and category chips as the Board list over every market, each a link to its trade screen with
// mark price, 24h change and status. Arrow keys move from the search field through the results. Halt status is
// checked only for the results on screen, under the picker's own reporter key.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { BottomSheet, Dialog } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { joinClassNames } from "@/lib/class-names";
import { ERROR_STATE_COPY, MARKET_LIST_COPY } from "@/lib/interface-copy";
import {
  countMarketsByCategory,
  DEFAULT_MARKET_SORT,
  selectMarkets,
  type MarketCategoryFilter,
} from "@/lib/market-list/market-list-filter";
import type { MarketListSnapshot } from "@/lib/market-list/market-list-poller";
import { buildTradePath } from "@/lib/navigation";
import { MEDIA_QUERIES, useMediaQuery } from "@/lib/use-media-query";
import { useVisibleMarketReporter } from "./market-data-hooks";
import { MarketCategoryChips, MarketSearchField } from "./market-list-controls";
import { MarketStatusLabels } from "./market-status-labels";
import { DailyChangeValue, MarketIdentity, MarkPriceValue } from "./market-values";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";

export interface MarketPickerProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (nextIsOpen: boolean) => void;
  readonly snapshot: MarketListSnapshot;
  readonly onRetry: () => void;
  readonly currentSymbol: string;
}

const PICKER_SKELETON_ROW_COUNT = 8;

/** Moves focus between the result links with the arrow keys; ArrowUp from the first returns to search. */
function moveFocusWithinResults(
  event: KeyboardEvent<HTMLElement>,
  resultsElement: HTMLElement | null,
  searchInput: HTMLInputElement | null,
): void {
  if (resultsElement === null || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) {
    return;
  }
  const links = Array.from(resultsElement.querySelectorAll<HTMLAnchorElement>("a[href]"));
  if (links.length === 0) {
    return;
  }
  event.preventDefault();
  const currentIndex = links.findIndex((link) => link === document.activeElement);
  if (event.key === "ArrowDown") {
    links[Math.min(currentIndex + 1, links.length - 1)]?.focus();
  } else if (currentIndex <= 0) {
    searchInput?.focus();
  } else {
    links[currentIndex - 1]?.focus();
  }
}

function MarketPickerContent({
  snapshot,
  onRetry,
  currentSymbol,
  onChoose,
}: {
  readonly snapshot: MarketListSnapshot;
  readonly onRetry: () => void;
  readonly currentSymbol: string;
  readonly onChoose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<MarketCategoryFilter>("all");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLUListElement>(null);

  const allMarkets = snapshot.markets;
  const counts = useMemo(
    () => (allMarkets === null ? null : countMarketsByCategory(allMarkets)),
    [allMarkets],
  );
  const results = useMemo(
    () =>
      allMarkets === null
        ? []
        : selectMarkets(allMarkets, { search, category, sort: DEFAULT_MARKET_SORT }),
    [allMarkets, search, category],
  );
  const rowsSignature = useMemo(() => results.map((market) => market.symbol).join(","), [results]);
  useVisibleMarketReporter("market-picker", resultsRef, rowsSignature);

  // The dialog focuses its first control (Close) when it opens, after this content mounts; move focus to search on
  // the next frame so typing filters straight away. Escape and Close still work as before.
  useEffect(() => {
    const frameHandle = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(frameHandle);
    };
  }, []);

  return (
    <div className="flex flex-col gap-3">
      {/* Search and chips stay in view while the results scroll beneath them. */}
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 flex flex-col gap-3 border-b bg-surface px-4 pt-4 pb-3">
        <MarketSearchField
          value={search}
          onValueChange={setSearch}
          inputRef={searchInputRef}
          onKeyDown={(event) => {
            moveFocusWithinResults(event, resultsRef.current, searchInputRef.current);
          }}
        />
        <MarketCategoryChips value={category} onValueChange={setCategory} counts={counts} />
      </div>

      {allMarkets === null ? (
        snapshot.phase === "loading" ? (
          <SkeletonGroup label={MARKET_LIST_COPY.loadingLabel}>
            <div aria-hidden="true" className="flex flex-col">
              {Array.from({ length: PICKER_SKELETON_ROW_COUNT }, (_unused, rowIndex) => (
                <div
                  key={rowIndex}
                  className="flex h-14 items-center justify-between border-b px-2"
                >
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          </SkeletonGroup>
        ) : (
          <ErrorState
            headingLevel={3}
            title={ERROR_STATE_COPY.marketData}
            description={MARKET_LIST_COPY.pickerUnavailable}
            {...(snapshot.phase === "not_configured" ? {} : { onRetry })}
          />
        )
      ) : results.length === 0 ? (
        <p role="status" className="px-2 py-6 text-center text-body text-ink-muted">
          {search.trim() !== ""
            ? MARKET_LIST_COPY.noSearchMatch(search.trim())
            : MARKET_LIST_COPY.noCategoryMatch}
        </p>
      ) : (
        <ul
          ref={resultsRef}
          aria-label={MARKET_LIST_COPY.pickerResultsLabel}
          onKeyDown={(event) => {
            moveFocusWithinResults(event, resultsRef.current, searchInputRef.current);
          }}
          className="flex flex-col"
        >
          {results.map((market) => {
            const isCurrent = market.symbol === currentSymbol;
            return (
              <li key={market.symbol} data-market-symbol={market.symbol}>
                <Link
                  href={buildTradePath(market.symbol)}
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={onChoose}
                  className={joinClassNames(
                    "flex min-h-14 items-center gap-3 rounded-input border-b px-2 py-2 hover:bg-canvas",
                    isCurrent && "bg-canvas",
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <MarketIdentity market={market} layout="inline" />
                    <MarketStatusLabels market={market} />
                  </span>
                  <span className="flex shrink-0 flex-col items-end text-table">
                    <MarkPriceValue market={market} />
                    <DailyChangeValue market={market} className="text-caption text-ink-muted" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function MarketPicker({
  isOpen,
  onOpenChange,
  snapshot,
  onRetry,
  currentSymbol,
}: MarketPickerProps) {
  const isMediumOrWider = useMediaQuery(MEDIA_QUERIES.medium, true);
  const Surface = isMediumOrWider ? Dialog : BottomSheet;
  return (
    <Surface
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={MARKET_LIST_COPY.pickerTitle}
      description={MARKET_LIST_COPY.pickerDescription}
    >
      {/* Mounted only while open, so search and filters start fresh each time and nothing is checked when closed. */}
      {isOpen ? (
        <MarketPickerContent
          snapshot={snapshot}
          onRetry={onRetry}
          currentSymbol={currentSymbol}
          onChoose={() => {
            onOpenChange(false);
          }}
        />
      ) : null}
    </Surface>
  );
}
