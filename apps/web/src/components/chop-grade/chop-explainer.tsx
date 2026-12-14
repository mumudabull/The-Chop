// File: apps/web/src/components/chop-grade/chop-explainer.tsx
// Purpose: how the CHOP grade is built, including a scale marked with a labeled example score. The example
// is computed from the same bands as live grades, and the caption says it is not a market reading.

import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { formatNumber } from "@/lib/number-format";
import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE } from "@/lib/regimes";
import { CHOP_ART } from "./art";
import { ChopArt } from "./chop-art";
import { ChopScale } from "./chop-scale";
import { CHOP_GRADE_COPY } from "./copy";
import {
  CHOP_BANDS,
  CHOP_GRADE_EXAMPLE_SCORE,
  CHOP_PERIOD,
  SHOCK_MULTIPLE,
  TREND_SCORE,
  bandForScore,
  bandRangeLabel,
} from "./grade";

export function ChopExplainer() {
  const exampleBand = bandForScore(CHOP_GRADE_EXAMPLE_SCORE);
  return (
    <section
      id="chop-grade-guide"
      aria-labelledby="chop-grade-guide-heading"
      className="flex min-w-0 flex-col gap-4"
    >
      <h2 id="chop-grade-guide-heading" className="text-title">
        {CHOP_GRADE_COPY.guideHeading}
      </h2>
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex max-w-2xl flex-col gap-3 text-body text-ink-muted">
          <p>{CHOP_GRADE_COPY.guideScore}</p>
          <p>
            The length is {formatNumber(CHOP_PERIOD)} finished days. A market enters the Snibbu
            range at {formatNumber(SNIBBU_ENTRY_SCORE, 1)} and stays there until the score falls
            below {formatNumber(SNIBBU_EXIT_SCORE, 0)}. A Dodo day does not end that hold. Below
            that, an up move over those {formatNumber(CHOP_PERIOD)} days is Mumu, and a down or flat
            move is Bobo. {formatNumber(TREND_SCORE, 1)} is the trend line. Scores at or above it,
            and below {formatNumber(SNIBBU_EXIT_SCORE, 0)}, are Turning. Scores below it are
            Trending.
          </p>
          <p>
            {CHOP_GRADE_COPY.guideShock} The multiple is {formatNumber(SHOCK_MULTIPLE)}.{" "}
            {CHOP_GRADE_COPY.guideStreak}
          </p>
          <p>{CHOP_GRADE_COPY.guideLetter}</p>
        </div>
        <figure className="flex min-w-0 flex-col gap-2">
          <ChopArt
            piece={CHOP_ART.parachute}
            className="h-auto w-full rounded-card border"
            sizes="(min-width: 1024px) 24rem, 100vw"
          />
          <figcaption className="text-caption text-ink-muted">
            {CHOP_GRADE_COPY.illustrationCaption}
          </figcaption>
        </figure>
      </div>
      <div className="flex flex-col gap-3 rounded-card border bg-surface p-4 md:p-6">
        <p className="text-body text-ink">
          {CHOP_GRADE_COPY.exampleCaption} A score of {formatNumber(CHOP_GRADE_EXAMPLE_SCORE, 0)} is
          letter {exampleBand.letter}, {exampleBand.tierName}. That score is in the Snibbu regime,
          because it is at or above {formatNumber(SNIBBU_ENTRY_SCORE, 1)}.
        </p>
        <ChopScale
          markerScore={CHOP_GRADE_EXAMPLE_SCORE}
          markerCaption={CHOP_GRADE_COPY.exampleCaption}
        />
        <BandTable />
        <DisclaimerLine />
      </div>
    </section>
  );
}

function BandTable() {
  return (
    <table className="w-full text-left text-body">
      <caption className="sr-only">{CHOP_GRADE_COPY.guideHeading}</caption>
      <thead>
        <tr className="text-caption text-ink-muted">
          <th scope="col" className="py-2 pr-3 font-medium">
            {CHOP_GRADE_COPY.letterLabel}
          </th>
          <th scope="col" className="py-2 pr-3 font-medium">
            {CHOP_GRADE_COPY.scoreLabel}
          </th>
          <th scope="col" className="py-2 font-medium">
            {CHOP_GRADE_COPY.tierLabel}
          </th>
        </tr>
      </thead>
      <tbody>
        {CHOP_BANDS.map((band, index) => {
          const higher = CHOP_BANDS[index - 1];
          return (
            <tr key={band.letter} className="border-t">
              <th scope="row" className="py-2 pr-3 font-medium">
                {band.letter}
              </th>
              <td className="py-2 pr-3 tabular-nums">
                {bandRangeLabel(band, higher === undefined ? null : higher.minScore)}
              </td>
              <td className="py-2">{band.tierName}</td>
            </tr>
          );
        })}
        <tr className="border-t">
          <th scope="row" className="py-2 pr-3 font-medium">
            S
          </th>
          <td className="py-2 pr-3">{CHOP_GRADE_COPY.shockRange}</td>
          <td className="py-2">{CHOP_GRADE_COPY.shockTier}</td>
        </tr>
        <tr className="border-t">
          <th scope="row" className="py-2 pr-3 font-medium">
            C
          </th>
          <td className="py-2 pr-3">While the market is not in Snibbu</td>
          <td className="py-2">{CHOP_GRADE_COPY.driftTier}</td>
        </tr>
      </tbody>
    </table>
  );
}
