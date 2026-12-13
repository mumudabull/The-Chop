// File: apps/web/src/components/regime-legend.tsx
// Purpose: explains the four CHOP regime labels with their mascot and colour swatch.

import { REGIME_DEFINITIONS, REGIME_DISPLAY_ORDER } from "@/lib/regimes";

export function RegimeLegend() {
  return (
    <ul className="grid gap-px overflow-hidden rounded-card border bg-hairline md:grid-cols-2">
      {REGIME_DISPLAY_ORDER.map((regimeLabel) => {
        const regime = REGIME_DEFINITIONS[regimeLabel];
        return (
          <li key={regime.label} className="bg-surface p-4">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-2.5 rounded-full ${regime.swatchClassName}`}
              />
              <span className="font-medium">{regime.mascotName}</span>
              <span className="text-body text-ink-muted">
                {regime.mascotAnimal} · {regime.summary}
              </span>
            </div>
            <p className="mt-2 text-body text-ink-muted">{regime.definition}</p>
          </li>
        );
      })}
    </ul>
  );
}
