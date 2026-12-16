// File: apps/web/src/components/ui/regime-portrait.tsx
// Purpose: RegimePortrait, the round mascot badge of the gold phone shell (design brief section 2,
// RegimeBadge): the regime's mascot cropped to a circle with a 2px white ring inside a 1.5px gold line.
// Sizes are 22 (trade header), 34 (market rows) and 64 (explainer cards). When a text label for the regime
// sits beside it, pass isDecorative so screen readers do not hear the regime twice; otherwise the image
// carries the regime's name and summary as its alternative text. Badges describe how a market has moved
// and are never a buy or sell call.

import Image from "next/image";
import { REGIME_MASCOT_ART, SNIBBU_ART } from "@/components/art/snibbu-art";
import { joinClassNames } from "@/lib/class-names";
import { PHONE_BOARD_COPY } from "@/lib/interface-copy";
import { REGIME_DEFINITIONS, type RegimeLabel } from "@/lib/regimes";

export type RegimePortraitSize = 22 | 34 | 64;

export interface RegimePortraitProps {
  readonly regime: RegimeLabel;
  readonly size: RegimePortraitSize;
  /** True when a visible text label names the regime next to the badge. */
  readonly isDecorative?: boolean;
  readonly className?: string;
}

export function RegimePortrait({
  regime,
  size,
  isDecorative = false,
  className,
}: RegimePortraitProps) {
  const regimeDefinition = REGIME_DEFINITIONS[regime];
  const artEntry = SNIBBU_ART[REGIME_MASCOT_ART[regime]];
  return (
    <Image
      src={artEntry.image}
      alt={
        isDecorative
          ? ""
          : PHONE_BOARD_COPY.regimeBadgeLabel(
              regimeDefinition.mascotName,
              regimeDefinition.summary.toLowerCase(),
            )
      }
      width={size}
      height={size}
      // Inline size: next/image keeps the source aspect ratio otherwise, and the circle needs a square box.
      style={{ width: size, height: size }}
      className={joinClassNames(
        "shrink-0 rounded-full bg-surface object-cover shadow-phone-badge",
        className,
      )}
    />
  );
}
