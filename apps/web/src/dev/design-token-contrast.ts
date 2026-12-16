// File: apps/web/src/dev/design-token-contrast.ts
// Purpose: DEVELOPMENT ONLY. Mirrors the colour tokens from globals.css (Section 4.3 roles on the dark
// snibbu.fun palette of 2026-12-16), computes WCAG 2.x contrast ratios, and lists the contrast table for the
// shell plus the table for gold fills. The /dev/ui gallery renders the table
// live and design-token-contrast.test.ts fails CI if globals.css drifts from this mirror or any pair stops
// meeting its required level.

/** Every colour token in globals.css, keyed by its Tailwind name. Must match globals.css exactly. */
export const COLOR_TOKEN_VALUES = {
  white: "#ffffff",
  canvas: "#0a0907",
  surface: "#15120d",
  "surface-raised": "#1f1b14",
  hairline: "#2e271b",
  ink: "#f4efe3",
  "ink-muted": "#b0a68f",
  accent: "#ffd21a",
  "regime-snibbu": "#d8b98a",
  "regime-mumu": "#5ec488",
  "regime-bobo": "#f08a80",
  "regime-dodo": "#a3acb6",
  "gold-50": "#fff8e1",
  "gold-100": "#ffefb8",
  "gold-200": "#ffe07a",
  "gold-300": "#ffd23f",
  "gold-400": "#f2b705",
  "gold-500": "#e0a800",
  "gold-600": "#b98500",
  "gold-700": "#8a6200",
  "gold-line": "#3b311d",
  "gold-line-soft": "#282216",
  "gold-ink": "#1f1600",
  "gold-ink-soft": "#4a3700",
  "gold-online": "#3ddc84",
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
    publishedRatio: 17.35,
    requirement: "aaa-text",
    usage: "Primary text on the page",
  },
  {
    foreground: "ink",
    background: "surface",
    publishedRatio: 16.28,
    requirement: "aaa-text",
    usage: "Primary text on cards",
  },
  {
    foreground: "ink",
    background: "surface-raised",
    publishedRatio: 14.94,
    requirement: "aaa-text",
    usage: "Primary text on hovered rows, wells and sheets",
  },
  {
    foreground: "ink-muted",
    background: "canvas",
    publishedRatio: 8.24,
    requirement: "aaa-text",
    usage: "Secondary text on the page",
  },
  {
    foreground: "ink-muted",
    background: "surface",
    publishedRatio: 7.74,
    requirement: "aaa-text",
    usage: "Secondary text on cards",
  },
  {
    foreground: "ink-muted",
    background: "surface-raised",
    publishedRatio: 7.1,
    requirement: "aaa-text",
    usage: "Secondary text on hovered rows and sheets",
  },
  {
    foreground: "accent",
    background: "surface",
    publishedRatio: 12.88,
    requirement: "aaa-text",
    usage: "Links and selected labels on cards",
  },
  {
    foreground: "accent",
    background: "canvas",
    publishedRatio: 13.73,
    requirement: "aaa-text",
    usage: "Links on the page",
  },
  {
    foreground: "gold-ink",
    background: "accent",
    publishedRatio: 12.35,
    requirement: "aaa-text",
    usage: "Text on a selected accent fill (segmented control, chips)",
  },
  {
    foreground: "regime-mumu",
    background: "surface",
    publishedRatio: 8.65,
    requirement: "aaa-text",
    usage: "Mumu label text on cards",
  },
  {
    foreground: "regime-bobo",
    background: "surface",
    publishedRatio: 7.7,
    requirement: "aaa-text",
    usage: "Bobo label text on cards",
  },
  {
    foreground: "regime-dodo",
    background: "surface",
    publishedRatio: 8.12,
    requirement: "aaa-text",
    usage: "Dodo label text on cards",
  },
  {
    foreground: "regime-snibbu",
    background: "surface",
    publishedRatio: 9.99,
    requirement: "aaa-text",
    usage: "Snibbu label text on cards",
  },
  {
    foreground: "gold-ink",
    background: "regime-snibbu",
    publishedRatio: 9.57,
    requirement: "aaa-text",
    usage: "Grade A and the Snibbu badge: gold-ink text on a sand fill",
  },
  {
    foreground: "ink-muted",
    background: "hairline",
    publishedRatio: 6.12,
    requirement: "aa-large-or-ui",
    usage: "Large text and icons on a hairline fill",
  },
];

/**
 * The gold phone shell's text and icon pairs (below 1024px only). Ratios are computed from the tokens; the
 * bar is a gradient from about gold-400 to gold-500, so text on it is checked against both ends.
 */
export const PHONE_GOLD_CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    foreground: "gold-ink",
    background: "gold-400",
    publishedRatio: 9.85,
    requirement: "aaa-text",
    usage: "Button and tab text on gold",
  },
  {
    foreground: "gold-ink",
    background: "gold-500",
    publishedRatio: 8.33,
    requirement: "aaa-text",
    usage: "Text on the darker end of a gold fill",
  },
  {
    foreground: "gold-ink-soft",
    background: "gold-400",
    publishedRatio: 6.29,
    requirement: "aa-text",
    usage: "Secondary text on the promo card",
  },
  {
    foreground: "gold-ink-soft",
    background: "gold-500",
    publishedRatio: 5.32,
    requirement: "aa-text",
    usage: "Secondary text on the darker end of the promo card",
  },
  {
    foreground: "gold-300",
    background: "gold-ink",
    publishedRatio: 12.4,
    requirement: "aaa-text",
    usage: "Gold text on a gold-ink tag",
  },
  {
    foreground: "gold-ink",
    background: "gold-100",
    publishedRatio: 15.59,
    requirement: "aaa-text",
    usage: "Market initials on a pale gold coin",
  },
  {
    foreground: "gold-online",
    background: "surface",
    publishedRatio: 10.47,
    requirement: "aa-large-or-ui",
    usage: "Connected-wallet dot on a card",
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
