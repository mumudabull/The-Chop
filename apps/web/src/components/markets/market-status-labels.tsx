"use client";

// File: apps/web/src/components/markets/market-status-labels.tsx
// Purpose: the Status cell of the All markets list and picker. Shows Imperial's halt flags (from the halt tracker,
// checked for on-screen markets only) and the reduce-only flag (from the market list) as text chips with an icon,
// never colour alone and never a regime colour. With nothing to report it says "No halt", "Checking" or "Not
// checked" in muted text, so an unchecked market is never presented as clear. Each label carries a visually hidden
// sentence for screen readers; the sighted explanation is in the list's footnote.

import {
  CircleDashed,
  OctagonAlert,
  ShieldMinus,
  Waypoints,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { memo } from "react";
import { Chip } from "@/components/ui/chip";
import { joinClassNames } from "@/lib/class-names";
import { MARKET_LIST_COPY } from "@/lib/interface-copy";
import type { Market } from "@/lib/market-list/market-list-response";
import { describeMarketStatus, type MarketStatusLabel } from "@/lib/market-list/market-status";
import { useHaltEntry } from "./market-data-hooks";

interface StatusLabelPresentation {
  readonly text: string;
  readonly icon: LucideIcon;
  readonly description: string;
  /** Critical states get an ink border and semibold text (passdown 2.3 warning styles). */
  readonly isCritical: boolean;
}

const STATUS_LABEL_PRESENTATION: Readonly<Record<MarketStatusLabel, StatusLabelPresentation>> = {
  halted: {
    text: MARKET_LIST_COPY.status.halted,
    icon: OctagonAlert,
    description: MARKET_LIST_COPY.statusDescriptions.halted,
    isCritical: true,
  },
  maintenance: {
    text: MARKET_LIST_COPY.status.maintenance,
    icon: Wrench,
    description: MARKET_LIST_COPY.statusDescriptions.maintenance,
    isCritical: false,
  },
  backup_liquidity: {
    text: MARKET_LIST_COPY.status.backupLiquidity,
    icon: Waypoints,
    description: MARKET_LIST_COPY.statusDescriptions.backupLiquidity,
    isCritical: false,
  },
  reduce_only: {
    text: MARKET_LIST_COPY.status.reduceOnly,
    icon: ShieldMinus,
    description: MARKET_LIST_COPY.statusDescriptions.reduceOnly,
    isCritical: false,
  },
};

export interface MarketStatusLabelsProps {
  readonly market: Pick<Market, "symbol" | "reduceOnly">;
  /** Right-aligns the labels, for the phone row where status sits at the end of the first line. */
  readonly align?: "start" | "end";
  readonly className?: string;
}

function MarketStatusLabelsComponent({
  market,
  align = "start",
  className,
}: MarketStatusLabelsProps) {
  const haltEntry = useHaltEntry(market.symbol);
  const statusView = describeMarketStatus(market, haltEntry);
  const hasHaltLabel = statusView.labels.some((label) => label !== "reduce_only");

  return (
    <span
      className={joinClassNames(
        "flex flex-wrap items-center gap-1",
        align === "end" && "justify-end",
        className,
      )}
    >
      {statusView.labels.map((label) => {
        const presentation = STATUS_LABEL_PRESENTATION[label];
        const description =
          label === "halted" && statusView.isHaltWithLimitedFills
            ? MARKET_LIST_COPY.statusDescriptions.haltedWithFills
            : presentation.description;
        return (
          <Chip
            key={label}
            icon={presentation.icon}
            className={joinClassNames(
              "h-5 px-1.5",
              presentation.isCritical && "border-ink font-semibold",
            )}
          >
            {presentation.text}
            <span className="sr-only">{`. ${description}`}</span>
          </Chip>
        );
      })}
      {!hasHaltLabel ? (
        <HaltCheckText haltCheck={statusView.haltCheck} isStale={statusView.isStaleHaltAnswer} />
      ) : null}
    </span>
  );
}

function HaltCheckText({
  haltCheck,
  isStale,
}: {
  readonly haltCheck: "clear" | "checking" | "not_checked";
  readonly isStale: boolean;
}) {
  if (haltCheck === "clear") {
    return (
      <span className="text-caption text-ink-muted">
        {MARKET_LIST_COPY.status.noHalt}
        {isStale ? (
          <>
            <span aria-hidden="true">*</span>
            <span className="sr-only">{`. ${MARKET_LIST_COPY.statusDescriptions.staleCheck}`}</span>
          </>
        ) : null}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-caption text-ink-muted">
      <CircleDashed aria-hidden="true" className="size-3" strokeWidth={1.75} />
      {haltCheck === "checking"
        ? MARKET_LIST_COPY.status.checking
        : MARKET_LIST_COPY.status.notChecked}
    </span>
  );
}

/** Memoized: a row's status re-renders only when its own halt entry or reduce-only flag changes. */
export const MarketStatusLabels = memo(MarketStatusLabelsComponent);
