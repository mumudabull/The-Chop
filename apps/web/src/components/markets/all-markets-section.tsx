"use client";

// File: apps/web/src/components/markets/all-markets-section.tsx
// Purpose: the Board's All markets list (passdown 2.4 a and 2.9 U2; spec v1 3.1). Lists every market chop-api
// serves from Imperial's list with live prices, search, category chips, sortable columns and halt / reduce-only
// status, so the board never limits what people can trade. It implements the passdown 2.6 states for the board
// table: layout-matched skeleton while loading; "No markets returned" with Retry; an error state with Retry when
// nothing has loaded; last-known prices dimmed with an "as of" time when chop-api stops answering; a rate-limited
// banner with a countdown that keeps the last values; and a delayed-prices banner when chop-api reports stale data.
// Search text and category are mirrored into the address (?q=&category=) so a filtered list can be shared.

import { LineChart, RotateCw, SearchX } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMonotonicDisplayClock } from "@/components/shell/market-data-status-provider";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { useViewerTimeZone } from "@/components/ui/time-text";
import {
  DATA_CHIP_COPY,
  EMPTY_STATE_COPY,
  ERROR_STATE_COPY,
  MARKET_LIST_COPY,
  RATE_LIMIT_COPY,
  STATUS_BANNER_COPY,
} from "@/lib/interface-copy";
import {
  countMarketsByCategory,
  DEFAULT_MARKET_SORT,
  nextMarketSort,
  parseCategoryFilter,
  selectMarkets,
  type MarketCategoryFilter,
  type MarketSort,
  type MarketSortKey,
} from "@/lib/market-list/market-list-filter";
import type { MarketListSnapshot } from "@/lib/market-list/market-list-poller";
import { formatTimeInZone, UTC_TIME_ZONE } from "@/lib/time-format";
import { MEDIA_QUERIES, useMediaQuery } from "@/lib/use-media-query";
import { useHaltTracking, useMarketList } from "./market-data-hooks";
import { MarketCategoryChips, MarketSearchField } from "./market-list-controls";
import { MarketRowList } from "./market-row-list";
import { MarketTable } from "./market-table";

/** Skeleton rows while loading: enough to fill a laptop screen, matching the 44px (table) and 64px (phone) rows. */
const SKELETON_ROW_COUNT = 10;
const SECTION_HEADING_ID = "all-markets-heading";
const SEARCH_PARAMETER = "q";
const CATEGORY_PARAMETER = "category";

function secondsUntil(deadlineMonotonic: number | null, monotonicNow: number): number {
  if (deadlineMonotonic === null) {
    return 0;
  }
  return Math.max(0, (deadlineMonotonic - monotonicNow) / 1000);
}

/** Writes search and category into the address without a navigation, keeping every other parameter. */
function writeFiltersToLocation(search: string, category: MarketCategoryFilter): void {
  const url = new URL(window.location.href);
  const trimmedSearch = search.trim();
  if (trimmedSearch === "") {
    url.searchParams.delete(SEARCH_PARAMETER);
  } else {
    url.searchParams.set(SEARCH_PARAMETER, trimmedSearch);
  }
  if (category === "all") {
    url.searchParams.delete(CATEGORY_PARAMETER);
  } else {
    url.searchParams.set(CATEGORY_PARAMETER, category);
  }
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, "", url);
  }
}

/** True when a key press should not be taken as the "/" shortcut (typing in a field, or a dialog is open). */
function isTypingContext(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    document.querySelector("dialog[open]") !== null
  );
}

/**
 * The Board's All markets section. Reading ?q= and ?category= needs the request's search parameters, which a
 * statically rendered page only has in the browser, so the section renders inside Suspense with a layout-matched
 * fallback (the same heading and skeleton the loading state shows).
 */
export function AllMarketsSection() {
  return (
    <Suspense fallback={<AllMarketsSectionFallback />}>
      <AllMarketsSectionContent />
    </Suspense>
  );
}

function AllMarketsSectionFallback() {
  return (
    <section aria-labelledby={SECTION_HEADING_ID} className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 id={SECTION_HEADING_ID} className="text-title">
          {MARKET_LIST_COPY.sectionTitle}
        </h2>
        <p className="max-w-2xl text-body text-ink-muted">{MARKET_LIST_COPY.sectionDescription}</p>
      </header>
      <div className="rounded-card border bg-surface">
        <MarketListSkeleton />
      </div>
    </section>
  );
}

function AllMarketsSectionContent() {
  const searchParameters = useSearchParams();
  const { snapshot, retry } = useMarketList();
  const haltPausedUntilMonotonic = useHaltTracking();
  const monotonicNow = useMonotonicDisplayClock();
  const isMediumOrWider = useMediaQuery(MEDIA_QUERIES.medium, true);
  const viewerTimeZone = useViewerTimeZone();

  // The address seeds the filters once; after that the inputs own them and mirror them back into the address.
  const [search, setSearch] = useState(() => searchParameters.get(SEARCH_PARAMETER) ?? "");
  const [category, setCategory] = useState<MarketCategoryFilter>(() =>
    parseCategoryFilter(searchParameters.get(CATEGORY_PARAMETER)),
  );
  const [sort, setSort] = useState<MarketSort>(DEFAULT_MARKET_SORT);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    writeFiltersToLocation(search, category);
  }, [search, category]);

  // "/" focuses search on keyboards, as on most market lists, unless the visitor is already typing somewhere.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingContext(event.target)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleSortChange = useCallback((pressedKey: MarketSortKey) => {
    setSort((currentSort) => nextMarketSort(currentSort, pressedKey));
  }, []);

  const allMarkets = snapshot.markets;
  const categoryCounts = useMemo(
    () => (allMarkets === null ? null : countMarketsByCategory(allMarkets)),
    [allMarkets],
  );
  const selectedMarkets = useMemo(
    () => (allMarkets === null ? [] : selectMarkets(allMarkets, { search, category, sort })),
    [allMarkets, search, category, sort],
  );
  const rowsSignature = useMemo(
    () => selectedMarkets.map((market) => market.symbol).join(","),
    [selectedMarkets],
  );

  const formatEpochTime = (epochMilliseconds: number): string => {
    const formatted = formatTimeInZone(new Date(epochMilliseconds), "time", viewerTimeZone);
    return viewerTimeZone === UTC_TIME_ZONE ? `${formatted} UTC` : formatted;
  };

  const totalCount = allMarkets?.length ?? 0;
  const isFiltered = search.trim() !== "" || category !== "all";
  const isDimmed = snapshot.phase === "unreachable" && allMarkets !== null;
  const haltPauseSeconds = secondsUntil(haltPausedUntilMonotonic, monotonicNow);

  return (
    <section aria-labelledby={SECTION_HEADING_ID} className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id={SECTION_HEADING_ID} className="text-title">
            {MARKET_LIST_COPY.sectionTitle}
          </h2>
          {allMarkets !== null ? (
            <p className="text-body text-ink-muted tabular-nums">
              {MARKET_LIST_COPY.marketCount(totalCount)}
            </p>
          ) : null}
        </div>
        <p className="max-w-2xl text-body text-ink-muted">{MARKET_LIST_COPY.sectionDescription}</p>
      </header>

      <div className="flex flex-col gap-3">
        <MarketSearchField
          value={search}
          onValueChange={setSearch}
          inputRef={searchInputRef}
          showShortcutHint
          className="md:max-w-sm"
        />
        <MarketCategoryChips value={category} onValueChange={setCategory} counts={categoryCounts} />
      </div>

      <StatusBanners
        snapshot={snapshot}
        monotonicNow={monotonicNow}
        formatEpochTime={formatEpochTime}
        onRetry={retry}
      />

      <div className="rounded-card border bg-surface">
        <MarketListBody
          snapshot={snapshot}
          monotonicNow={monotonicNow}
          isMediumOrWider={isMediumOrWider}
          selectedMarkets={selectedMarkets}
          search={search}
          isFiltered={isFiltered}
          sort={sort}
          onSortChange={handleSortChange}
          isDimmed={isDimmed}
          rowsSignature={rowsSignature}
          onRetry={retry}
          onClearSearch={() => {
            setSearch("");
            searchInputRef.current?.focus();
          }}
          onShowAllCategories={() => {
            setCategory("all");
          }}
        />
      </div>

      {allMarkets !== null && allMarkets.length > 0 ? (
        <footer className="flex flex-col gap-2 text-caption text-ink-muted">
          <p role="status" className="tabular-nums">
            {isFiltered
              ? MARKET_LIST_COPY.filteredCount(selectedMarkets.length, totalCount)
              : MARKET_LIST_COPY.marketCount(totalCount)}
          </p>
          {haltPauseSeconds > 0 ? (
            <p>{MARKET_LIST_COPY.haltChecksPaused(haltPauseSeconds)}</p>
          ) : null}
          <p className="max-w-3xl">{MARKET_LIST_COPY.statusFootnote}</p>
          <p className="max-w-3xl">{MARKET_LIST_COPY.closedMarketsNote}</p>
          {(categoryCounts?.other ?? 0) > 0 ? (
            <p className="max-w-3xl">{`${MARKET_LIST_COPY.categoryLabels.other}: ${MARKET_LIST_COPY.otherCategoryDescription}`}</p>
          ) : null}
        </footer>
      ) : null}
    </section>
  );
}

interface StatusBannersProps {
  readonly snapshot: MarketListSnapshot;
  readonly monotonicNow: number;
  readonly formatEpochTime: (epochMilliseconds: number) => string;
  readonly onRetry: () => void;
}

/** Banners shown above the list while last-known data is on screen (passdown 2.6 Error and Rate-limited). */
function StatusBanners({ snapshot, monotonicNow, formatEpochTime, onRetry }: StatusBannersProps) {
  if (snapshot.markets === null || snapshot.markets.length === 0) {
    return null;
  }
  const retrySeconds = secondsUntil(snapshot.nextAttemptAtMonotonic, monotonicNow);

  if (snapshot.phase === "unreachable") {
    return (
      <Banner
        tone="notice"
        title={ERROR_STATE_COPY.marketData}
        isLiveAnnouncement
        action={
          <Button variant="secondary" size="compact" leadingIcon={RotateCw} onClick={onRetry}>
            {ERROR_STATE_COPY.retry}
          </Button>
        }
      >
        {snapshot.lastSuccessAtEpoch !== null
          ? `${MARKET_LIST_COPY.lastKnownAsOf(formatEpochTime(snapshot.lastSuccessAtEpoch))} `
          : null}
        {DATA_CHIP_COPY.retryingIn(retrySeconds)}
      </Banner>
    );
  }
  if (snapshot.phase === "throttled") {
    return (
      <Banner tone="notice" title={RATE_LIMIT_COPY.retryingIn(retrySeconds)} isLiveAnnouncement>
        {RATE_LIMIT_COPY.refreshSlowed}
      </Banner>
    );
  }

  const dataState = snapshot.status?.state;
  if (dataState === "delayed" || dataState === "offline") {
    const pricesUpdatedAt =
      snapshot.status?.pricesUpdatedAt === null || snapshot.status?.pricesUpdatedAt === undefined
        ? null
        : Date.parse(snapshot.status.pricesUpdatedAt);
    return (
      <Banner tone="notice" title={STATUS_BANNER_COPY.stalePriceTitle} isLiveAnnouncement>
        {pricesUpdatedAt !== null && Number.isFinite(pricesUpdatedAt)
          ? MARKET_LIST_COPY.lastKnownAsOf(formatEpochTime(pricesUpdatedAt))
          : DATA_CHIP_COPY.offline}
      </Banner>
    );
  }
  if (dataState === "rate_limited") {
    return (
      <Banner tone="info" title={MARKET_LIST_COPY.pricesDelayedCaption} isLiveAnnouncement>
        {RATE_LIMIT_COPY.refreshSlowed}
      </Banner>
    );
  }
  return null;
}

interface MarketListBodyProps {
  readonly snapshot: MarketListSnapshot;
  readonly monotonicNow: number;
  readonly isMediumOrWider: boolean;
  readonly selectedMarkets: ReturnType<typeof selectMarkets>;
  readonly search: string;
  readonly isFiltered: boolean;
  readonly sort: MarketSort;
  readonly onSortChange: (pressedKey: MarketSortKey) => void;
  readonly isDimmed: boolean;
  readonly rowsSignature: string;
  readonly onRetry: () => void;
  readonly onClearSearch: () => void;
  readonly onShowAllCategories: () => void;
}

function MarketListBody({
  snapshot,
  monotonicNow,
  isMediumOrWider,
  selectedMarkets,
  search,
  isFiltered,
  sort,
  onSortChange,
  isDimmed,
  rowsSignature,
  onRetry,
  onClearSearch,
  onShowAllCategories,
}: MarketListBodyProps) {
  if (snapshot.phase === "not_configured") {
    return (
      <ErrorState
        headingLevel={3}
        title={ERROR_STATE_COPY.marketData}
        description={DATA_CHIP_COPY.notConfigured}
      />
    );
  }

  const markets = snapshot.markets;
  if (markets === null) {
    const retrySeconds = secondsUntil(snapshot.nextAttemptAtMonotonic, monotonicNow);
    if (snapshot.phase === "unreachable") {
      return (
        <ErrorState
          headingLevel={3}
          title={ERROR_STATE_COPY.marketData}
          description={`${DATA_CHIP_COPY.serviceUnreachable} ${DATA_CHIP_COPY.retryingIn(retrySeconds)}`}
          onRetry={onRetry}
        />
      );
    }
    if (snapshot.phase === "throttled") {
      return (
        <ErrorState
          headingLevel={3}
          title={RATE_LIMIT_COPY.retryingIn(retrySeconds)}
          description={RATE_LIMIT_COPY.refreshSlowed}
        />
      );
    }
    return <MarketListSkeleton />;
  }

  if (markets.length === 0) {
    return (
      <EmptyState
        icon={LineChart}
        headingLevel={3}
        title={EMPTY_STATE_COPY.boardMarkets}
        primaryAction={
          <Button variant="secondary" leadingIcon={RotateCw} onClick={onRetry}>
            {ERROR_STATE_COPY.retry}
          </Button>
        }
      />
    );
  }

  if (selectedMarkets.length === 0 && isFiltered) {
    const trimmedSearch = search.trim();
    return (
      <EmptyState
        icon={SearchX}
        headingLevel={3}
        title={
          trimmedSearch !== ""
            ? MARKET_LIST_COPY.noSearchMatch(trimmedSearch)
            : MARKET_LIST_COPY.noCategoryMatch
        }
        primaryAction={
          trimmedSearch !== "" ? (
            <Button variant="secondary" onClick={onClearSearch}>
              {MARKET_LIST_COPY.clearSearch}
            </Button>
          ) : undefined
        }
        secondaryAction={
          <Button variant="ghost" onClick={onShowAllCategories}>
            {MARKET_LIST_COPY.showAllCategories}
          </Button>
        }
      />
    );
  }

  return isMediumOrWider ? (
    <MarketTable
      markets={selectedMarkets}
      sort={sort}
      onSortChange={onSortChange}
      isDimmed={isDimmed}
      rowsSignature={rowsSignature}
    />
  ) : (
    <MarketRowList markets={selectedMarkets} isDimmed={isDimmed} rowsSignature={rowsSignature} />
  );
}

/**
 * Loading state: real headers, hairline blocks at the final row sizes, no spinner (passdown 2.6). Both layouts are
 * rendered and CSS picks one, so the skeleton is right on the first paint, before the width is known in JavaScript.
 */
function MarketListSkeleton() {
  const rowIndexes = Array.from({ length: SKELETON_ROW_COUNT }, (_unused, rowIndex) => rowIndex);
  const headerLabels = [
    MARKET_LIST_COPY.columnMarket,
    MARKET_LIST_COPY.columnCategory,
    MARKET_LIST_COPY.columnMark,
    MARKET_LIST_COPY.column24h,
    MARKET_LIST_COPY.columnFunding,
    MARKET_LIST_COPY.columnMaxLeverage,
    MARKET_LIST_COPY.columnStatus,
  ];
  return (
    <SkeletonGroup label={MARKET_LIST_COPY.loadingLabel}>
      <ul aria-hidden="true" className="md:hidden">
        {rowIndexes.map((rowIndex) => (
          <li
            key={rowIndex}
            className="flex min-h-16 items-center gap-3 border-b px-3 py-2 last:border-b-0"
          >
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex justify-between gap-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-14" />
              </div>
              <div className="flex justify-between gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-16" />
              </div>
            </div>
            <Skeleton className="h-11 w-16" />
          </li>
        ))}
      </ul>
      <div aria-hidden="true" className="hidden md:block">
        <div className="grid h-9 grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))_5rem] items-center gap-3 border-b px-3 text-caption font-medium text-ink-muted">
          {headerLabels.map((headerLabel) => (
            <span key={headerLabel} className="truncate">
              {headerLabel}
            </span>
          ))}
          <span />
        </div>
        {rowIndexes.map((rowIndex) => (
          <div
            key={rowIndex}
            className="grid h-11 grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))_5rem] items-center gap-3 border-b px-3 last:border-b-0"
          >
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-3 w-14" />
            <Skeleton className="ml-auto h-3 w-16" />
            <Skeleton className="ml-auto h-3 w-12" />
            <Skeleton className="ml-auto h-3 w-14" />
            <Skeleton className="ml-auto h-3 w-10" />
            <Skeleton className="h-3 w-14" />
            <Skeleton className="ml-auto h-8 w-16" />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}
