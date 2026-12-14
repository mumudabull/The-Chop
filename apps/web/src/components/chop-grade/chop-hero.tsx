// File: apps/web/src/components/chop-grade/chop-hero.tsx
// Purpose: the CHOP Index headline on the Board: the grade well, the empty or live status, and the cast
// cutout. A ready board summarises counts. It does not pick one market out as a featured trade.

import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { RegimeBadge } from "@/components/ui/regime-badge";
import { formatNumber } from "@/lib/number-format";
import { REGIME_DISPLAY_ORDER } from "@/lib/regimes";
import { formatUtcTitle } from "@/lib/time-format";
import { CHOP_ART } from "./art";
import { ChopArt } from "./chop-art";
import { ChopScale } from "./chop-scale";
import { CHOP_GRADE_COPY } from "./copy";
import { GradeFacts } from "./grade-facts";
import {
  describeChopGradeGap,
  type ChopGradeReading,
  type ChopGradeResult,
} from "./load-chop-grades";

const IN_PAGE_LINK_CLASS =
  "inline-flex min-h-11 items-center text-body text-accent underline-offset-4 hover:underline";

export function ChopHero({ result }: { readonly result: ChopGradeResult }) {
  return (
    <section
      aria-labelledby="chop-index-heading"
      className="grid min-w-0 gap-6 lg:grid-cols-2 lg:items-center lg:gap-10"
    >
      <div className="order-2 flex min-w-0 flex-col gap-4 lg:order-1">
        <div className="flex flex-col gap-3">
          <h2 id="chop-index-heading" className="text-display">
            {CHOP_GRADE_COPY.indexHeading}
          </h2>
          <p className="max-w-xl text-body text-ink-muted">{CHOP_GRADE_COPY.indexLead}</p>
          <p className="flex flex-wrap gap-x-4">
            <a className={IN_PAGE_LINK_CLASS} href="#chop-grade-board">
              {CHOP_GRADE_COPY.gradeBoardLink}
            </a>
            <a className={IN_PAGE_LINK_CLASS} href="#chop-grade-guide">
              {CHOP_GRADE_COPY.guideLink}
            </a>
          </p>
        </div>
        <div className="flex flex-col gap-4 rounded-card border bg-surface p-4 md:p-6">
          <ChopArt
            piece={CHOP_ART.mascot}
            className="size-16 rounded-card object-cover"
            sizes="64px"
          />
          <HeroStatus result={result} />
          <ChopScale />
          <DisclaimerLine />
        </div>
      </div>
      <ChopArt
        piece={CHOP_ART.cutout}
        preload
        sizes="(min-width: 1024px) 36rem, 100vw"
        className="animate-chop-arrive order-1 h-auto w-full lg:order-2"
      />
    </section>
  );
}

function HeroStatus({ result }: { readonly result: ChopGradeResult }) {
  switch (result.status) {
    case "unavailable":
      return (
        <div className="flex flex-col gap-3">
          <GradeFacts reading={null} />
          <p className="text-body text-ink">{describeChopGradeGap(result.reason)}</p>
        </div>
      );
    case "ready":
      return <ReadySummary readings={result.readings} asOf={result.asOf} />;
    default: {
      const unexpected: never = result;
      throw new Error(`Unknown CHOP grade result: ${String(unexpected)}`);
    }
  }
}

function ReadySummary({
  readings,
  asOf,
}: {
  readonly readings: readonly ChopGradeReading[];
  readonly asOf: string;
}) {
  if (readings.length === 0) {
    return <p className="text-body text-ink">{CHOP_GRADE_COPY.emptyReading}</p>;
  }
  const asOfDate = new Date(asOf);
  const asOfText = Number.isNaN(asOfDate.getTime()) ? null : formatUtcTitle(asOfDate);
  const counts = new Map<ChopGradeReading["regime"], number>();
  for (const reading of readings) {
    counts.set(reading.regime, (counts.get(reading.regime) ?? 0) + 1);
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-heading">
        <span className="tabular-nums">{formatNumber(readings.length)}</span>{" "}
        {CHOP_GRADE_COPY.gradedMarkets}
      </p>
      <ul className="flex flex-wrap gap-3">
        {REGIME_DISPLAY_ORDER.map((regime) => {
          const count = counts.get(regime) ?? 0;
          if (count === 0) {
            return null;
          }
          return (
            <li key={regime} className="flex items-center gap-2">
              <RegimeBadge regime={regime} showSummary />
              <span className="text-body tabular-nums">{formatNumber(count)}</span>
            </li>
          );
        })}
      </ul>
      {asOfText !== null ? (
        <p className="text-caption text-ink-muted">
          {CHOP_GRADE_COPY.asOfLabel} {asOfText}
        </p>
      ) : null}
    </div>
  );
}
