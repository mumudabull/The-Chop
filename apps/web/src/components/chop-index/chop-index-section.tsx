// File: apps/web/src/components/chop-index/chop-index-section.tsx
// Purpose: ChopIndexSection, the CHOP Index block of the Board: headline and basket grades, the market
// grades table, and the grade scale, all from one server-computed snapshot. Carries the CHOP disclaimer
// (plan section 4.1) and says plainly when grades cannot be shown rather than inventing values.

import type { ChopIndexSnapshot } from "@/lib/chop-index/chop-index-snapshot";
import { ErrorState } from "@/components/ui/error-state";
import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { TimeText } from "@/components/ui/time-text";
import { closeTimeOfDay } from "@/lib/chop-index/daily-candles";
import { CHOP_INDEX_COPY } from "@/lib/interface-copy";
import { formatTimeInZone, UTC_TIME_ZONE } from "@/lib/time-format";
import { ChopGradeScale } from "./chop-grade-scale";
import { ChopIndexOverview } from "./chop-index-overview";
import { ChopMarketGrades, newestReadingDayStart } from "./chop-market-grades";

export interface ChopIndexSectionProps {
  readonly snapshot: ChopIndexSnapshot;
}

export function ChopIndexSection({ snapshot }: ChopIndexSectionProps) {
  const newestDayStartUnixSeconds = newestReadingDayStart(snapshot.markets);
  const hasAnyReading = newestDayStartUnixSeconds !== null;
  return (
    <section aria-labelledby="chop-index-heading" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="chop-index-heading" className="text-title">
          {CHOP_INDEX_COPY.sectionTitle}
        </h2>
        <p className="max-w-2xl text-body text-ink-muted">{CHOP_INDEX_COPY.sectionDescription}</p>
        {hasAnyReading ? (
          <p className="text-caption text-ink-muted">
            {CHOP_INDEX_COPY.asOfPrefix}{" "}
            {/* The newest reading's candle opened on its day start and closed 24 hours later at 00:00 UTC. */}
            {formatTimeInZone(
              new Date(closeTimeOfDay(newestDayStartUnixSeconds) * 1000),
              "date",
              UTC_TIME_ZONE,
            )}{" "}
            {CHOP_INDEX_COPY.asOfSuffix}. {CHOP_INDEX_COPY.computedPrefix}{" "}
            <TimeText value={snapshot.computedAtUnixSeconds * 1000} displayFormat="date-time" />.
          </p>
        ) : null}
      </header>

      {hasAnyReading ? (
        <>
          <ChopIndexOverview headline={snapshot.headline} baskets={snapshot.baskets} />
          <div className="flex flex-col gap-3">
            <h3 className="text-heading">{CHOP_INDEX_COPY.marketsHeading}</h3>
            <ChopMarketGrades
              markets={snapshot.markets}
              newestDayStartUnixSeconds={newestDayStartUnixSeconds}
            />
            <p className="text-caption text-ink-muted">{CHOP_INDEX_COPY.previewDescription}</p>
            <p className="text-caption text-ink-muted">{CHOP_INDEX_COPY.sourceLine}</p>
          </div>
        </>
      ) : (
        <ErrorState
          title={CHOP_INDEX_COPY.unavailableTitle}
          description={CHOP_INDEX_COPY.unavailableDescription}
          headingLevel={3}
        />
      )}

      <DisclaimerLine />
      <ChopGradeScale />
    </section>
  );
}
