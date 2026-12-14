// File: apps/web/src/components/regime-legend.tsx
// Purpose: explains the four CHOP regime labels with their mascot badge and colour swatch. The badges
// are small round crops (plan rule: flat, low-key mascot badges, no large illustrations), and this legend
// is only used on explanatory screens, never next to the order ticket, positions or chart.

import { REGIME_MASCOT_ART, SnibbuAvatar } from "@/components/art/snibbu-art";
import { REGIME_DEFINITIONS, REGIME_DISPLAY_ORDER } from "@/lib/regimes";

export function RegimeLegend() {
  return (
    <ul className="grid gap-px overflow-hidden rounded-card border bg-hairline md:grid-cols-2">
      {REGIME_DISPLAY_ORDER.map((regimeLabel) => {
        const regime = REGIME_DEFINITIONS[regimeLabel];
        return (
          <li key={regime.label} className="flex items-start gap-3 bg-surface p-4">
            <SnibbuAvatar size={40} art={REGIME_MASCOT_ART[regime.label]} isDecorative />
            <div className="flex min-w-0 flex-col">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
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
            </div>
          </li>
        );
      })}
    </ul>
  );
}
