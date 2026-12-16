// File: apps/web/src/dev/design-token-contrast.ts
// Purpose: DEVELOPMENT ONLY. Mirrors the colour tokens (Section 4.3 roles, warmed by the gold desktop pass of
// 2026-12-15) and the gold phone shell tokens from
// globals.css, computes WCAG 2.x contrast ratios, and lists the contrast table from passdown 2.3 plus the
// phone shell's own table (design brief of 2026-12-15). The /dev/ui gallery renders the table
// live and design-token-contrast.test.ts fails CI if globals.css drifts from this mirror or any pair stops
// meeting its required level.

/** Every colour token in globals.css, keyed by its Tailwind name. Must match globals.css exactly. */
export const COLOR_TOKEN_VALUES = {
  white: "#ffffff",
  canvas: "#fdf9ee",
  surface: "#ffffff",
  hairline: "#f0e3bd",
  ink: "#2a1e00",
  "ink-muted": "#6b5418",
  accent: "#8a6200",
  "regime-snibbu": "#c8a97e",
  "regime-mumu": "#4d7c5a",
  "regime-bobo": "#a0524d",
  "regime-dodo": "#57606a",
  "gold-50": "#fff8e1",
  "gold-100": "#ffefb8",
  "gold-200": "#ffe07a",
  "gold-300": "#ffd23f",
  "gold-400": "#f2b705",
  "gold-500": "#e0a800",
  "gold-600": "#b98500",
  "gold-700": "#8a6200",
  "gold-cream": "#fff6d6",
  "gold-line": "#ebcb6b",
  "gold-line-soft": "#f3de9c",
  "gold-ink": "#2a1e00",
  "gold-ink-soft": "#4a3700",
  "gold-muted": "#6b5418",
  "gold-online": "#2f8f4e",
} as const;

export type ColorTokenName = keyof typeof COLOR_TOKEN_VALUES;

/** WCAG thresholds: 4.5 for body text (AA), 3 for large text and non-text UI (AA, 1.4.11), 7 for AAA. */
export type ContrastRequirement = "aaa-text" | "aa-text" | "aa-large-or-ui" | "decorative";

export const CONTRAST_REQUIREMENT_MINIMUMS: Readonly<Record<ContrastRequirement, number>> = {
  "aaa-text": 7,
  "aa-text": 4.5,
  "aa-large-or-ui": 3,
  decorative: 1,
};

export interface ContrastPair {
  readonly foreground: ColorTokenName;
  readonly background: ColorTokenName;
  /**
   * Ratio for the current tokens, rounded to two decimals. Passdown 2.3 published the first set for the slate
   * palette; the gold desktop pass of 2026-12-15 recomputed them for the warm palette, and the test keeps this
   * table equal to what the tokens actually give.
   */
  readonly publishedRatio: number;
  readonly requirement: ContrastRequirement;
  readonly usage: string;
}

/** The passdown 2.3 contrast table, one entry per foreground and background combination. */
export const PASSDOWN_CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    foreground: "ink",
    background: "canvas",
    publishedRatio: 15.54,
    requirement: "aaa-text",
    usage: "Primary text on the page",
  },
  {
    foreground: "ink",
    background: "surface",
    publishedRatio: 16.35,
    requirement: "aaa-text",
    usage: "Primary text on cards",
  },
  {
    foreground: "ink-muted",
    background: "canvas",
    publishedRatio: 6.87,
    requirement: "aa-text",
    usage: "Secondary text on the page",
  },
  {
    foreground: "ink-muted",
    background: "surface",
    publishedRatio: 7.23,
    requirement: "aa-text",
    usage: "Secondary text and control borders on cards",
  },
  {
    foreground: "accent",
    background: "surface",
    publishedRatio: 5.49,
    requirement: "aa-text",
    usage: "Links and ghost buttons on cards",
  },
  {
    foreground: "accent",
    background: "canvas",
    publishedRatio: 5.21,
    requirement: "aa-text",
    usage: "Links on the page",
  },
  {
    foreground: "white",
    background: "accent",
    publishedRatio: 5.49,
    requirement: "aa-text",
    usage: "Primary button label",
  },
  {
    foreground: "regime-mumu",
    background: "surface",
    publishedRatio: 4.83,
    requirement: "aa-text",
    usage: "Mumu badge border and text",
  },
  {
    foreground: "white",
    background: "regime-mumu",
    publishedRatio: 4.83,
    requirement: "aa-text",
    usage: "White on Mumu fill",
  },
  {
    foreground: "regime-bobo",
    background: "surface",
    publishedRatio: 5.51,
    requirement: "aa-text",
    usage: "Bobo badge border",
  },
  {
    foreground: "regime-dodo",
    background: "surface",
    publishedRatio: 6.39,
    requirement: "aa-text",
    usage: "Dodo badge border",
  },
  {
    foreground: "regime-snibbu",
    background: "surface",
    publishedRatio: 2.23,
    requirement: "decorative",
    usage: "Sand: dots, borders and fills only, never text",
  },
  {
    foreground: "ink",
    background: "regime-snibbu",
    publishedRatio: 7.35,
    requirement: "aaa-text",
    usage: "Ink text on the Snibbu sand chip",
  },
  {
    foreground: "ink-muted",
    background: "hairline",
    publishedRatio: 5.65,
    requirement: "aa-large-or-ui",
    usage: "Large text and icons only",
  },
];

/**
 * The gold phone shell's text and icon pairs (below 1024px only). Ratios are computed from the tokens; the
 * bar is a gradient from about gold-400 to gold-500, so text on it is checked against both ends.
 */
export const PHONE_GOLD_CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    foreground: "gold-ink",
    background: "gold-cream",
    publishedRatio: 15.11,
    requirement: "aaa-text",
    usage: "Primary text on the phone page",
  },
  {
    foreground: "gold-ink",
    background: "white",
    publishedRatio: 16.35,
    requirement: "aaa-text",
    usage: "Primary text on phone cards and pills",
  },
  {
    foreground: "gold-ink",
    background: "gold-400",
    publishedRatio: 9,
    requirement: "aaa-text",
    usage: "Current tab label and button text on gold",
  },
  {
    foreground: "gold-ink",
    background: "gold-500",
    publishedRatio: 7.61,
    requirement: "aaa-text",
    usage: "Text on the darker end of the gold bar",
  },
  {
    foreground: "gold-ink-soft",
    background: "gold-400",
    publishedRatio: 6.29,
    requirement: "aa-text",
    usage: "Inactive tab labels on the bar",
  },
  {
    foreground: "gold-ink-soft",
    background: "gold-500",
    publishedRatio: 5.32,
    requirement: "aa-text",
    usage: "Inactive tab labels on the darker end of the bar",
  },
  {
    foreground: "gold-muted",
    background: "gold-cream",
    publishedRatio: 6.68,
    requirement: "aa-text",
    usage: "Sublines and meta on the phone page",
  },
  {
    foreground: "gold-muted",
    background: "white",
    publishedRatio: 7.23,
    requirement: "aaa-text",
    usage: "Sublines and meta on phone cards",
  },
  {
    foreground: "gold-300",
    background: "gold-ink",
    publishedRatio: 11.32,
    requirement: "aaa-text",
    usage: "Gold icon and NEW tag text on the brown and ink fills",
  },
  {
    foreground: "gold-ink",
    background: "regime-snibbu",
    publishedRatio: 7.35,
    requirement: "aaa-text",
    usage: "Grade A chip text on sand",
  },
  {
    foreground: "gold-online",
    background: "white",
    publishedRatio: 4.07,
    requirement: "aa-large-or-ui",
    usage: "Connected-wallet dot on the white avatar ring",
  },
];

/** Parses "#rrggbb" into 0 to 255 channel values. */
function parseHexColor(hexColor: string): readonly [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hexColor);
  if (match === null) {
    throw new Error(`Expected a #rrggbb colour, got "${hexColor}"`);
  }
  const [, redHex = "", greenHex = "", blueHex = ""] = match;
  return [parseInt(redHex, 16), parseInt(greenHex, 16), parseInt(blueHex, 16)];
}

/** WCAG 2.x relative luminance of an sRGB colour. */
export function getRelativeLuminance(hexColor: string): number {
  const [red, green, blue] = parseHexColor(hexColor).map((channel) => {
    const normalisedChannel = channel / 255;
    return normalisedChannel <= 0.04045
      ? normalisedChannel / 12.92
      : ((normalisedChannel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2.x contrast ratio between two colours, from 1 to 21. */
export function getContrastRatio(firstHexColor: string, secondHexColor: string): number {
  const firstLuminance = getRelativeLuminance(firstHexColor);
  const secondLuminance = getRelativeLuminance(secondHexColor);
  const lighterLuminance = Math.max(firstLuminance, secondLuminance);
  const darkerLuminance = Math.min(firstLuminance, secondLuminance);
  return (lighterLuminance + 0.05) / (darkerLuminance + 0.05);
}

/** Computed ratio for one table pair, using the token mirror. */
export function getPairContrastRatio(pair: ContrastPair): number {
  return getContrastRatio(COLOR_TOKEN_VALUES[pair.foreground], COLOR_TOKEN_VALUES[pair.background]);
}
