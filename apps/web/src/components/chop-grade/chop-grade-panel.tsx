// File: apps/web/src/components/chop-grade/chop-grade-panel.tsx
// Purpose: the grade for one market: character art, an empty or filled gauge, the letter and the streak.
// Reads loadMarketGrade only. Safe to drop above a trade terminal.

import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { REGIME_DEFINITIONS, REGIME_DISPLAY_ORDER, type RegimeLabel } from "@/lib/regimes";
import { CHOP_ART, type ArtPiece } from "./art";
import { ChopArt } from "./chop-art";
import { ChopScale } from "./chop-scale";
import { CHOP_GRADE_COPY } from "./copy";
import { GradeFacts } from "./grade-facts";
import {
  describeChopGradeGap,
  loadMarketGrade,
  type ChopMarketGradeResult,
} from "./load-chop-grades";

const REGIME_PORTRAIT: Readonly<Record<RegimeLabel, ArtPiece>> = {
  snibbu: CHOP_ART.snibbuCoffee,
  mumu: CHOP_ART.mumu,
  bobo: CHOP_ART.bobo,
  dodo: CHOP_ART.dodo,
};

export interface ChopGradePanelProps {
  readonly symbol: string;
}

export function ChopGradePanel({ symbol }: ChopGradePanelProps) {
  const result = loadMarketGrade(symbol);
  return (
    <section
      aria-labelledby="market-chop-grade"
      className="flex flex-col gap-4 rounded-card border bg-surface p-4"
    >
      <h2 id="market-chop-grade" className="text-heading">
        {CHOP_GRADE_COPY.indexHeading}
      </h2>
      <PanelBody result={result} />
      {result.status === "ready" ? (
        <ChopScale
          markerScore={result.reading.score}
          markerCaption={`${symbol} ${CHOP_GRADE_COPY.scoreLabel.toLowerCase()}`}
        />
      ) : (
        <ChopScale />
      )}
      <DisclaimerLine />
    </section>
  );
}

function PanelBody({ result }: { readonly result: ChopMarketGradeResult }) {
  switch (result.status) {
    case "unavailable":
      return (
        <div className="flex flex-col gap-3">
          <RegimeFaces />
          <GradeFacts reading={null} />
          <p className="text-body text-ink">{describeChopGradeGap(result.reason)}</p>
        </div>
      );
    case "missing":
      return (
        <div className="flex flex-col gap-3">
          <RegimeFaces />
          <p className="text-body text-ink">{CHOP_GRADE_COPY.missingGrade}</p>
        </div>
      );
    case "ready":
      return (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="w-32 shrink-0">
            <ChopArt
              piece={REGIME_PORTRAIT[result.reading.regime]}
              className="h-auto w-full object-contain"
              sizes="128px"
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <GradeFacts reading={result.reading} />
          </div>
        </div>
      );
    default: {
      const unexpected: never = result;
      throw new Error(`Unknown market grade: ${String(unexpected)}`);
    }
  }
}

function RegimeFaces() {
  return (
    <ul className="grid grid-cols-4 gap-2">
      {REGIME_DISPLAY_ORDER.map((regime) => (
        <li key={regime} className="flex min-w-0 flex-col items-center gap-1">
          <ChopArt
            piece={REGIME_PORTRAIT[regime]}
            className="h-auto w-full object-contain"
            sizes="80px"
          />
          <span className="text-caption text-ink">{REGIME_DEFINITIONS[regime].mascotName}</span>
        </li>
      ))}
    </ul>
  );
}
