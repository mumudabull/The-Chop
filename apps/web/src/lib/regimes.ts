// File: apps/web/src/lib/regimes.ts
// Purpose: canonical definitions of the four CHOP regime labels (plan section 1) and their design tokens,
// shared by every component that shows a regime. Descriptions are factual, backward-looking definitions;
// they must never be phrased as buy, sell, long or short guidance (plan section 4.1).

export type RegimeLabel = "snibbu" | "mumu" | "bobo" | "dodo";

export interface RegimeDefinition {
  readonly label: RegimeLabel;
  readonly mascotName: string;
  readonly mascotAnimal: string;
  readonly summary: string;
  readonly definition: string;
  /** Tailwind background utility for the regime swatch. Written out in full so Tailwind's scanner emits it. */
  readonly swatchClassName: string;
}

/** Score at or above which a market enters the Snibbu (crab range) regime. */
export const SNIBBU_ENTRY_SCORE = 61.8;
/** Score below which a market leaves the Snibbu regime. The gap to the entry score stops label flicker. */
export const SNIBBU_EXIT_SCORE = 50;

// A Record keyed by the union is exhaustive by construction: adding a label fails to compile until it is defined here.
export const REGIME_DEFINITIONS: Readonly<Record<RegimeLabel, RegimeDefinition>> = {
  snibbu: {
    label: "snibbu",
    mascotName: "Snibbu",
    mascotAnimal: "crab",
    summary: "Sideways range",
    definition: `The score reached ${SNIBBU_ENTRY_SCORE} and has not since fallen below ${SNIBBU_EXIT_SCORE}.`,
    swatchClassName: "bg-regime-snibbu",
  },
  mumu: {
    label: "mumu",
    mascotName: "Mumu",
    mascotAnimal: "bull",
    summary: "Up move",
    definition: "Not in a range, and the move over the last 14 days was up.",
    swatchClassName: "bg-regime-mumu",
  },
  bobo: {
    label: "bobo",
    mascotName: "Bobo",
    mascotAnimal: "bear",
    summary: "Down move",
    definition: "Not in a range, and the move over the last 14 days was down.",
    swatchClassName: "bg-regime-bobo",
  },
  dodo: {
    label: "dodo",
    mascotName: "Dodo",
    mascotAnimal: "black swan",
    summary: "Shock day",
    definition:
      "A single day whose move was at least three times the normal daily swing. It lasts one day.",
    swatchClassName: "bg-regime-dodo",
  },
};

/** Display order used by legends and filters. */
export const REGIME_DISPLAY_ORDER: readonly RegimeLabel[] = ["snibbu", "mumu", "bobo", "dodo"];
