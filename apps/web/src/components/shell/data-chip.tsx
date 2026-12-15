"use client";

// File: apps/web/src/components/shell/data-chip.tsx
// Purpose: the DataChip (passdown 2.5 and 1.4 item 18): a visible statement of how fresh market data is, so
// price lag is never hidden. The "bar" variant sits in the top bar as a link to the Transparency page's
// market data section, with source and last update (local time, UTC on hover) in a tooltip. The "line"
// variant is the footer's plain-text version. The "pill" variant is the gold phone bar's 44px round white
// pill (design brief section 2), linking to the same section: the bar has no room for the state name, so
// the pill shows the state's icon and carries the name as its accessible name and tooltip, while the
// footer line under every page spells it out. Colour never carries the state: every state has its own
// lucide icon and its name in text.

import {
  CircleDashed,
  Clock,
  CloudOff,
  Hourglass,
  Radio,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { TimeText } from "@/components/ui/time-text";
import { Tooltip } from "@/components/ui/tooltip";
import { joinClassNames } from "@/lib/class-names";
import { DATA_CHIP_COPY } from "@/lib/interface-copy";
import { TRANSPARENCY_DESTINATION, TRANSPARENCY_MARKET_DATA_ANCHOR } from "@/lib/navigation";
import type { DataChipState, DataChipView } from "@/lib/market-data-status/data-chip-view";
import { useDataChipView } from "./market-data-status-provider";

/** One icon per state so the chip never relies on colour (WCAG 1.4.1). */
const STATE_ICONS: Readonly<Record<DataChipState, LucideIcon>> = {
  live: Radio,
  fallback: RefreshCw,
  delayed: Clock,
  rate_limited: Hourglass,
  offline: CloudOff,
  checking: CircleDashed,
};

export type DataChipVariant = "bar" | "line" | "pill";

export interface DataChipProps {
  readonly variant: DataChipVariant;
  readonly className?: string;
}

export function DataChip({ variant, className }: DataChipProps) {
  const dataChipView = useDataChipView();
  switch (variant) {
    case "bar":
      return <DataChipBar dataChipView={dataChipView} className={className} />;
    case "pill":
      return <DataChipPill dataChipView={dataChipView} className={className} />;
    case "line":
      return <DataChipLine dataChipView={dataChipView} className={className} />;
  }
}

interface DataChipPartProps {
  readonly dataChipView: DataChipView;
  readonly className?: string | undefined;
}

/** Tooltip body: the state sentence, then source and last price update when known. */
function DataChipDetails({ dataChipView }: { readonly dataChipView: DataChipView }) {
  return (
    <span className="flex flex-col gap-1 py-0.5 text-left">
      <span>{dataChipView.description}</span>
      {dataChipView.priceSourceLabel !== null ? (
        <span className="text-ink-muted">
          {DATA_CHIP_COPY.sourceHeading}: {dataChipView.priceSourceLabel}
        </span>
      ) : null}
      {dataChipView.pricesUpdatedAtEpoch !== null ? (
        <span className="text-ink-muted">
          {DATA_CHIP_COPY.pricesUpdatedHeading}:{" "}
          <TimeText value={dataChipView.pricesUpdatedAtEpoch} />
        </span>
      ) : null}
    </span>
  );
}

function DataChipBar({ dataChipView, className }: DataChipPartProps) {
  const StateIcon = STATE_ICONS[dataChipView.state];
  return (
    <Tooltip
      side="bottom"
      align="end"
      content={<DataChipDetails dataChipView={dataChipView} />}
      {...(className !== undefined ? { className } : {})}
    >
      {(triggerProps) => (
        // The link is 44px tall on touch layouts for the target size; the visible chip inside stays 28px.
        <Link
          {...triggerProps}
          href={`${TRANSPARENCY_DESTINATION.href}#${TRANSPARENCY_MARKET_DATA_ANCHOR}`}
          data-data-chip-state={dataChipView.state}
          className="group inline-flex h-11 items-center rounded-chip lg:h-9"
        >
          <span className="inline-flex h-7 items-center gap-1.5 rounded-chip border border-ink-muted bg-surface px-2 text-caption font-medium whitespace-nowrap text-ink transition-colors duration-150 group-hover:bg-canvas">
            <StateIcon aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            <span>
              <span className="sr-only">{DATA_CHIP_COPY.chipPrefix}: </span>
              {dataChipView.label}
            </span>
            {dataChipView.priceAgeText !== null && dataChipView.state !== "checking" ? (
              <span className="font-normal text-ink-muted">{dataChipView.priceAgeText}</span>
            ) : null}
          </span>
        </Link>
      )}
    </Tooltip>
  );
}

/** Gold phone bar: a white pill with the state icon; the details live on the Transparency page. */
function DataChipPill({ dataChipView, className }: DataChipPartProps) {
  const StateIcon = STATE_ICONS[dataChipView.state];
  const accessibleName = `${DATA_CHIP_COPY.chipPrefix}: ${dataChipView.label}`;
  return (
    <Link
      href={`${TRANSPARENCY_DESTINATION.href}#${TRANSPARENCY_MARKET_DATA_ANCHOR}`}
      data-data-chip-state={dataChipView.state}
      title={accessibleName}
      className={joinClassNames(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-phone-pill bg-white text-gold-ink shadow-phone-pill",
        className,
      )}
    >
      <StateIcon aria-hidden="true" className="size-5" strokeWidth={2.2} />
      <span className="sr-only">{accessibleName}</span>
    </Link>
  );
}

function DataChipLine({ dataChipView, className }: DataChipPartProps) {
  const StateIcon = STATE_ICONS[dataChipView.state];
  return (
    <p
      data-data-chip-state={dataChipView.state}
      className={joinClassNames("flex items-start gap-2 text-caption text-ink-muted", className)}
    >
      <StateIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" strokeWidth={1.75} />
      <span>
        <span className="font-medium text-ink">
          {DATA_CHIP_COPY.chipPrefix}: {dataChipView.label}.
        </span>{" "}
        {dataChipView.description}
        {dataChipView.priceSourceLabel !== null ? (
          <>
            {" "}
            {DATA_CHIP_COPY.sourceHeading}: {dataChipView.priceSourceLabel}.
          </>
        ) : null}
      </span>
    </p>
  );
}
