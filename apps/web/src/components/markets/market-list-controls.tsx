"use client";

// File: apps/web/src/components/markets/market-list-controls.tsx
// Purpose: the search field and category chips above the All markets list and inside the market picker (spec v1
// 3.1 items 1 and 2). Search is a 40px field with a lucide Search icon and a clear button, filtering symbol and name
// as you type; the chips are single-select toggles (All, Crypto, Equities, Commodities, FX, Rates, Pre-IPO, plus
// Other only when some market has no category) with live counts. On phones the chip row scrolls sideways inside
// itself; the page never does.

import { Search, X } from "lucide-react";
import { useId, type KeyboardEvent, type Ref } from "react";
import { ToggleChip } from "@/components/ui/chip";
import { Field, TEXT_CONTROL_CLASS_NAMES } from "@/components/ui/field";
import { joinClassNames } from "@/lib/class-names";
import { MARKET_LIST_COPY } from "@/lib/interface-copy";
import {
  MARKET_CATEGORY_FILTERS,
  MAXIMUM_SEARCH_LENGTH,
  type MarketCategoryFilter,
} from "@/lib/market-list/market-list-filter";

export interface MarketSearchFieldProps {
  readonly value: string;
  readonly onValueChange: (nextValue: string) => void;
  readonly inputRef?: Ref<HTMLInputElement>;
  /** Extra keyboard handling, for example ArrowDown into the picker's list. */
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** Shows the "Press / to search" hint (desktop list only). */
  readonly showShortcutHint?: boolean;
  readonly className?: string;
}

export function MarketSearchField({
  value,
  onValueChange,
  inputRef,
  onKeyDown,
  showShortcutHint = false,
  className,
}: MarketSearchFieldProps) {
  const baseId = useId();
  const fieldIds = {
    controlId: `${baseId}-control`,
    helperId: `${baseId}-helper`,
    errorId: `${baseId}-error`,
  };
  return (
    <Field fieldIds={fieldIds} label={MARKET_LIST_COPY.searchLabel} hideLabel className={className}>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
          strokeWidth={1.75}
        />
        <input
          ref={inputRef}
          id={fieldIds.controlId}
          type="search"
          value={value}
          maxLength={MAXIMUM_SEARCH_LENGTH}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={MARKET_LIST_COPY.searchPlaceholder}
          aria-keyshortcuts={showShortcutHint ? "/" : undefined}
          onChange={(event) => {
            onValueChange(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && value !== "") {
              // Clear first; a second Escape reaches the enclosing dialog and closes it.
              event.preventDefault();
              event.stopPropagation();
              onValueChange("");
              return;
            }
            onKeyDown?.(event);
          }}
          className={joinClassNames(
            TEXT_CONTROL_CLASS_NAMES,
            // Hide the browser's own clear control; the button below is the one clear affordance.
            "pr-20 pl-9 md:h-10 [&::-webkit-search-cancel-button]:appearance-none",
          )}
        />
        <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center gap-1">
          {showShortcutHint && value === "" ? (
            <kbd
              aria-hidden="true"
              title={MARKET_LIST_COPY.searchShortcutHint}
              className="hidden rounded-chip border border-ink-muted px-1.5 text-caption text-ink-muted md:inline"
            >
              /
            </kbd>
          ) : null}
          {value !== "" ? (
            <button
              type="button"
              onClick={() => {
                onValueChange("");
              }}
              aria-label={MARKET_LIST_COPY.clearSearch}
              title={MARKET_LIST_COPY.clearSearch}
              className="inline-flex size-9 items-center justify-center rounded-input text-ink-muted hover:bg-canvas hover:text-ink md:size-8"
            >
              <X aria-hidden="true" className="size-4" strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
      </div>
    </Field>
  );
}

export interface MarketCategoryChipsProps {
  readonly value: MarketCategoryFilter;
  readonly onValueChange: (nextValue: MarketCategoryFilter) => void;
  readonly counts: Readonly<Record<MarketCategoryFilter, number>> | null;
  readonly className?: string;
}

export function MarketCategoryChips({
  value,
  onValueChange,
  counts,
  className,
}: MarketCategoryChipsProps) {
  // "Other" appears only while some market has no category, so the row never offers an empty bucket.
  const filters = MARKET_CATEGORY_FILTERS.filter(
    (filter) => filter !== "other" || (counts?.other ?? 0) > 0 || value === "other",
  );
  return (
    <div
      role="group"
      aria-label={MARKET_LIST_COPY.categoryGroupLabel}
      // Scrolls sideways inside itself on phones; `relative` keeps the sr-only counts from widening the page.
      className={joinClassNames(
        "relative -mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0",
        className,
      )}
    >
      {filters.map((filter) => {
        const count = counts?.[filter];
        return (
          <ToggleChip
            key={filter}
            isPressed={value === filter}
            onClick={() => {
              onValueChange(filter);
            }}
            className="shrink-0 snap-start gap-1.5"
          >
            {MARKET_LIST_COPY.categoryLabels[filter]}
            {count !== undefined ? (
              <span
                className={joinClassNames(
                  "tabular-nums",
                  value === filter ? "text-white" : "text-ink-muted",
                )}
              >
                {count}
              </span>
            ) : null}
          </ToggleChip>
        );
      })}
    </div>
  );
}
