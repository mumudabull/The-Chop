// File: apps/web/src/components/chop-grade/chop-scoreboard.tsx
// Purpose: the CHOP grade board. Until grades connect, the seven markets stay in catalog order with empty
// scores. A ready result sorts by CHOP score, highest first. Rows link to the market. Not a profit board.

import type { ReactNode } from "react";
import Link from "next/link";
import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { RegimeBadge, StreakLabel } from "@/components/ui/regime-badge";
import { joinClassNames } from "@/lib/class-names";
import { formatNumber } from "@/lib/number-format";
import { buildTradePath } from "@/lib/navigation";
import { CHOP_ART } from "./art";
import { ChopArt } from "./chop-art";
import { CHOP_GRADE_COPY } from "./copy";
import { CHOP_GRADE_BOARD_SYMBOLS } from "./grade";
import {
  describeChopGradeGap,
  rankChopReadings,
  type ChopGradeReading,
  type ChopGradeResult,
} from "./load-chop-grades";

export function ChopScoreboard({ result }: { readonly result: ChopGradeResult }) {
  return (
    <section
      id="chop-grade-board"
      aria-labelledby="chop-grade-board-heading"
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="grid items-center gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
        <div className="mx-auto w-36 shrink-0 md:mx-0">
          <ChopArt piece={CHOP_ART.weather} className="h-auto w-full" sizes="144px" />
        </div>
        <div className="flex flex-col gap-2">
          <h2 id="chop-grade-board-heading" className="text-title">
            {CHOP_GRADE_COPY.boardHeading}
          </h2>
          <p className="max-w-2xl text-body text-ink-muted">
            {result.status === "ready"
              ? CHOP_GRADE_COPY.boardRankedNote
              : CHOP_GRADE_COPY.boardCatalogNote}
          </p>
          {result.status === "unavailable" ? (
            <p className="text-body text-ink">{describeChopGradeGap(result.reason)}</p>
          ) : null}
        </div>
      </div>
      {result.status === "ready" ? (
        <RankedRows readings={rankChopReadings(result.readings)} />
      ) : (
        <CatalogRows />
      )}
      <DisclaimerLine />
    </section>
  );
}

function CatalogRows() {
  return (
    <ul className="flex flex-col gap-2">
      {CHOP_GRADE_BOARD_SYMBOLS.map((symbol) => (
        <li key={symbol}>
          <BoardLink symbol={symbol}>
            <span aria-hidden="true" className="block h-2 rounded-full border bg-canvas" />
            <span className="text-caption text-ink-muted">{CHOP_GRADE_COPY.notAvailable}</span>
          </BoardLink>
        </li>
      ))}
    </ul>
  );
}

function RankedRows({ readings }: { readonly readings: readonly ChopGradeReading[] }) {
  if (readings.length === 0) {
    return <p className="text-body text-ink">{CHOP_GRADE_COPY.emptyReading}</p>;
  }
  return (
    <ol className="flex flex-col gap-2">
      {readings.map((reading, index) => (
        <li key={reading.symbol}>
          <BoardLink symbol={reading.symbol} rank={index + 1}>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-heading tabular-nums">{formatNumber(reading.score, 1)}</span>
              <span className="text-heading">{reading.letter}</span>
              <span className="text-body text-ink-muted">{reading.tierName}</span>
              <RegimeBadge regime={reading.regime} />
              <StreakLabel streakDays={reading.streakDays} />
            </span>
            <span aria-hidden="true" className="relative block h-2 rounded-full border bg-canvas">
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-ink"
                style={{ width: `${reading.score}%` }}
              />
            </span>
          </BoardLink>
        </li>
      ))}
    </ol>
  );
}

function BoardLink({
  symbol,
  rank,
  children,
}: {
  readonly symbol: string;
  readonly rank?: number;
  readonly children: ReactNode;
}) {
  return (
    <Link
      href={buildTradePath(symbol)}
      className={joinClassNames(
        "grid min-h-11 items-center gap-3 rounded-card border bg-surface px-3 py-3",
        "hover:bg-canvas",
        rank === undefined
          ? "grid-cols-[4.5rem_minmax(0,1fr)]"
          : "grid-cols-[1.5rem_4.5rem_minmax(0,1fr)]",
      )}
    >
      {rank !== undefined ? (
        <span className="text-caption text-ink-muted tabular-nums">{formatNumber(rank)}</span>
      ) : null}
      <span className="text-heading">{symbol}</span>
      <span className="flex min-w-0 flex-col gap-1">{children}</span>
    </Link>
  );
}
