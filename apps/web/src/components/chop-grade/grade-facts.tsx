// File: apps/web/src/components/chop-grade/grade-facts.tsx
// Purpose: the score, letter, tier, regime and streak for one reading, or an honest empty row when there
// is no reading. Colour is never the only signal: the regime name is in the badge.

import type { ReactNode } from "react";
import { RegimeBadge, StreakLabel } from "@/components/ui/regime-badge";
import { formatNumber } from "@/lib/number-format";
import { CHOP_GRADE_COPY } from "./copy";
import type { ChopGradeReading } from "./load-chop-grades";

export interface GradeFactsProps {
  readonly reading: ChopGradeReading | null;
}

export function GradeFacts({ reading }: GradeFactsProps) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
      <Fact label={CHOP_GRADE_COPY.scoreLabel}>
        <span className={reading === null ? "text-body text-ink-muted" : "text-title tabular-nums"}>
          {reading === null ? CHOP_GRADE_COPY.notAvailable : formatNumber(reading.score, 1)}
        </span>
      </Fact>
      <Fact label={CHOP_GRADE_COPY.letterLabel}>
        <span className={reading === null ? "text-body text-ink-muted" : "text-title"}>
          {reading === null ? CHOP_GRADE_COPY.notAvailable : reading.letter}
        </span>
      </Fact>
      <Fact label={CHOP_GRADE_COPY.tierLabel}>
        <span className="text-body">
          {reading === null ? (
            <span className="text-ink-muted">{CHOP_GRADE_COPY.notAvailable}</span>
          ) : (
            reading.tierName
          )}
        </span>
      </Fact>
      <Fact label={CHOP_GRADE_COPY.regimeLabel}>
        {reading === null ? (
          <span className="text-body text-ink-muted">{CHOP_GRADE_COPY.notAvailable}</span>
        ) : (
          <RegimeBadge regime={reading.regime} />
        )}
      </Fact>
      <Fact label={CHOP_GRADE_COPY.streakLabel}>
        {reading === null ? (
          <span className="text-body text-ink-muted">{CHOP_GRADE_COPY.notAvailable}</span>
        ) : (
          <StreakLabel streakDays={reading.streakDays} />
        )}
      </Fact>
    </dl>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
