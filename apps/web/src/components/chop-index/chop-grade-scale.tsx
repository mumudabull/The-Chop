// File: apps/web/src/components/chop-index/chop-grade-scale.tsx
// Purpose: ChopGradeScale, a 0 to 100 bar split into the four grade bands with each band's letter, name
// and score range, so anyone can see exactly how a score becomes a grade. The A band carries the Snibbu
// sand tint: passdown 2.4 allows the regime colour on "the Snibbu zone on the CHOP scale", and grade A
// starts at the same 61.8 line. Other bands stay neutral. Snibbu's sideways-crabs art sits beside the scale
// as the picture of grade A.

import { SnibbuArtFigure } from "@/components/art/snibbu-art";
import { CHOP_GRADE_DEFINITIONS } from "@/lib/chop-index/chop-grade";
import { CHOP_INDEX_COPY } from "@/lib/interface-copy";
import { joinClassNames } from "@/lib/class-names";
import { formatNumber } from "@/lib/number-format";
import { ChopGradeMark } from "./chop-grade-mark";

/** Low to high, so the bar reads left (0, trending) to right (100, deep chop) like the score itself. */
const BANDS_LOW_TO_HIGH = [...CHOP_GRADE_DEFINITIONS].reverse();

function formatBound(score: number): string {
  return Number.isInteger(score) ? String(score) : formatNumber(score, 1, 1);
}

export function ChopGradeScale() {
  return (
    <div className="grid items-start gap-6 rounded-card border bg-surface p-4 lg:grid-cols-[1fr_16rem] lg:p-6">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-heading">{CHOP_INDEX_COPY.scaleHeading}</h3>
          <p className="max-w-2xl text-body text-ink-muted">{CHOP_INDEX_COPY.scaleDescription}</p>
        </div>

        <div aria-hidden="true" className="flex flex-col gap-1">
          <div className="flex h-3 overflow-hidden rounded-full border border-ink-muted">
            {BANDS_LOW_TO_HIGH.map((band, bandIndex) => (
              <div
                key={band.letter}
                style={{ width: `${String(band.maximumScore - band.minimumScore)}%` }}
                className={joinClassNames(
                  band.letter === "A" ? "bg-regime-snibbu" : "bg-surface-raised",
                  bandIndex > 0 ? "border-l border-ink-muted" : null,
                )}
              />
            ))}
          </div>
          <div className="relative h-4 text-caption text-ink-muted tabular-nums">
            {[0, ...BANDS_LOW_TO_HIGH.map((band) => band.maximumScore)].map((boundary) => (
              <span
                key={boundary}
                className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
                style={{ left: `${String(boundary)}%` }}
              >
                {formatBound(boundary)}
              </span>
            ))}
          </div>
          <p className="text-right text-caption text-ink-muted">
            {CHOP_INDEX_COPY.snibbuZoneLabel}
          </p>
        </div>

        <ul className="grid gap-3 md:grid-cols-2">
          {CHOP_GRADE_DEFINITIONS.map((grade) => (
            <li key={grade.letter} className="flex items-start gap-3">
              <ChopGradeMark grade={grade.letter} />
              <div className="flex flex-col">
                <span className="text-body font-medium">
                  {grade.name}{" "}
                  <span className="font-normal text-ink-muted tabular-nums">
                    {formatBound(grade.minimumScore)} to {formatBound(grade.maximumScore)}
                  </span>
                </span>
                <span className="text-caption text-ink-muted">{grade.description}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <SnibbuArtFigure
        art="crabWeather"
        sizes="(min-width: 1024px) 256px, 100vw"
        caption={CHOP_INDEX_COPY.scaleArtCaption}
        className="max-w-80 lg:max-w-none"
      />
    </div>
  );
}
