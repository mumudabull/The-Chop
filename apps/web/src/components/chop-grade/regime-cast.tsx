// File: apps/web/src/components/chop-grade/regime-cast.tsx
// Purpose: the four CHOP regimes with their character art. Definitions come from the shared regime list.
// The disclaimer sits with the cards.

import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { REGIME_DEFINITIONS, REGIME_DISPLAY_ORDER, type RegimeLabel } from "@/lib/regimes";
import { CHOP_ART, type ArtPiece } from "./art";
import { ChopArt } from "./chop-art";
import { CHOP_GRADE_COPY } from "./copy";

const REGIME_PORTRAIT: Readonly<Record<RegimeLabel, ArtPiece>> = {
  snibbu: CHOP_ART.snibbuCoffee,
  mumu: CHOP_ART.mumu,
  bobo: CHOP_ART.bobo,
  dodo: CHOP_ART.dodo,
};

export function RegimeCast() {
  return (
    <section aria-labelledby="chop-regimes-heading" className="flex min-w-0 flex-col gap-4">
      <h2 id="chop-regimes-heading" className="text-title">
        {CHOP_GRADE_COPY.castHeading}
      </h2>
      <ul className="grid gap-4 sm:grid-cols-2">
        {REGIME_DISPLAY_ORDER.map((regime) => {
          const definition = REGIME_DEFINITIONS[regime];
          return (
            <li key={regime} className="overflow-hidden rounded-card border bg-surface">
              <div className="bg-canvas px-4 pt-4">
                <ChopArt
                  piece={REGIME_PORTRAIT[regime]}
                  className="mx-auto h-auto w-full max-w-56 object-contain"
                  sizes="224px"
                />
              </div>
              <div className="flex flex-col gap-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`size-2.5 rounded-full ${definition.swatchClassName} ${
                      regime === "snibbu" ? "border border-ink" : ""
                    }`}
                  />
                  <h3 className="text-heading">{definition.mascotName}</h3>
                  <span className="text-body text-ink-muted">
                    {definition.mascotAnimal} · {definition.summary}
                  </span>
                </div>
                <p className="text-body text-ink-muted">{definition.definition}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <DisclaimerLine />
    </section>
  );
}
