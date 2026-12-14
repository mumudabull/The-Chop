// File: apps/web/src/components/chop-grade/chop-grade-feature.tsx
// Purpose: the Board's CHOP Index feature. It reads grades only through loadChopGrades, so an empty source
// renders empty states and a ready source renders the board. Drop this in above any market list.

import { CastGallery } from "./cast-gallery";
import { ChopExplainer } from "./chop-explainer";
import { ChopHero } from "./chop-hero";
import { ChopScoreboard } from "./chop-scoreboard";
import { loadChopGrades } from "./load-chop-grades";
import { RegimeCast } from "./regime-cast";

export function ChopGradeFeature() {
  const result = loadChopGrades();
  return (
    <div className="flex min-w-0 flex-col gap-8 lg:gap-12">
      <ChopHero result={result} />
      <ChopScoreboard result={result} />
      <ChopExplainer />
      <RegimeCast />
      <CastGallery />
    </div>
  );
}
