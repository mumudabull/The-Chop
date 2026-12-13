"use client";

// File: apps/web/src/components/transparency/market-data-panel.tsx
// Purpose: the Transparency page's market data rows, read live from chop-api /health through the shell's
// shared poller: state, price source, when prices and the market list last updated, how many markets are
// listed, and whether the live stream is connected. Follows the passdown 2.6 Transparency row: skeleton
// rows while loading, "Source unavailable" per row when there is nothing to show, and last-known values
// with an "as of" time when the latest request failed.

import { SkeletonGroup, Skeleton } from "@/components/ui/skeleton";
import { AsOfText, TimeText } from "@/components/ui/time-text";
import { NumberText } from "@/components/ui/number-text";
import { useDataChipView } from "@/components/shell/market-data-status-provider";
import { ERROR_STATE_COPY, TRANSPARENCY_COPY } from "@/lib/interface-copy";
import { DetailRows, type DetailRow } from "./detail-rows";

const ROW_LABELS = [
  TRANSPARENCY_COPY.stateRow,
  TRANSPARENCY_COPY.sourceRow,
  TRANSPARENCY_COPY.pricesUpdatedRow,
  TRANSPARENCY_COPY.marketListUpdatedRow,
  TRANSPARENCY_COPY.marketCountRow,
  TRANSPARENCY_COPY.streamRow,
] as const;

function SourceUnavailable() {
  return <span className="text-ink-muted">{ERROR_STATE_COPY.source}</span>;
}

export function MarketDataPanel() {
  const dataChipView = useDataChipView();

  if (dataChipView.state === "checking") {
    return (
      <SkeletonGroup label={TRANSPARENCY_COPY.dataSourcesHeading.toLowerCase()}>
        <DetailRows
          rows={ROW_LABELS.map((label) => ({
            label,
            value: <Skeleton className="ml-auto h-4 w-24" />,
          }))}
        />
      </SkeletonGroup>
    );
  }

  const rows: DetailRow[] = [
    {
      label: TRANSPARENCY_COPY.stateRow,
      value: (
        <span className="flex flex-col gap-0.5 md:items-end">
          <span className="font-medium">{dataChipView.label}</span>
          <span className="text-caption text-ink-muted">{dataChipView.description}</span>
        </span>
      ),
    },
    {
      label: TRANSPARENCY_COPY.sourceRow,
      value: dataChipView.priceSourceLabel ?? <SourceUnavailable />,
    },
    {
      label: TRANSPARENCY_COPY.pricesUpdatedRow,
      value:
        dataChipView.pricesUpdatedAtEpoch === null ? (
          <SourceUnavailable />
        ) : (
          <TimeText value={dataChipView.pricesUpdatedAtEpoch} />
        ),
    },
    {
      label: TRANSPARENCY_COPY.marketListUpdatedRow,
      value:
        dataChipView.catalogUpdatedAtEpoch === null ? (
          <SourceUnavailable />
        ) : (
          <TimeText value={dataChipView.catalogUpdatedAtEpoch} />
        ),
    },
    {
      label: TRANSPARENCY_COPY.marketCountRow,
      value:
        dataChipView.marketCount === null ? (
          <SourceUnavailable />
        ) : (
          <NumberText value={dataChipView.marketCount} />
        ),
    },
    {
      label: TRANSPARENCY_COPY.streamRow,
      value:
        dataChipView.isStreamConnected === null ? (
          <SourceUnavailable />
        ) : dataChipView.isStreamConnected ? (
          TRANSPARENCY_COPY.streamConnected
        ) : (
          TRANSPARENCY_COPY.streamDisconnected
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-2" data-market-data-panel={dataChipView.state}>
      <DetailRows rows={rows} />
      {dataChipView.isLastKnown && dataChipView.answeredAtEpoch !== null ? (
        <p className="text-caption text-ink-muted">
          {ERROR_STATE_COPY.lastKnownValues} <AsOfText value={dataChipView.answeredAtEpoch} />
        </p>
      ) : null}
    </div>
  );
}
