// File: apps/web/src/dev/design-token-contrast.ts
// Purpose: DEVELOPMENT ONLY. Mirrors the Section 4.3 colour tokens from globals.css, computes WCAG 2.x
// contrast ratios, and lists the contrast table from passdown 2.3. The /dev/ui gallery renders the table
// live and design-token-contrast.test.ts fails CI if globals.css drifts from this mirror or any pair stops
// meeting its required level.

/** Every colour token in globals.css, keyed by its Tailwind name. Must match globals.css exactly. */
export const COLOR_TOKEN_VALUES = {
  white: "#ffffff",
  canvas: "#fafaf9",
  surface: "#ffffff",
  hairline: "#e7e5e4",
  ink: "#1c1917",
  "ink-muted": "#78716c",
  accent: "#3b5b7a",
  "regime-snibbu": "#c8a97e",
  "regime-mumu": "#4d7c5a",
  "regime-bobo": "#a0524d",
  "regime-dodo": "#57606a",
  gain: "#2f6b4f",
  loss: "#a33a32",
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
  /** Ratio published in passdown 2.3, rounded to two decimals. */
  readonly publishedRatio: number;
  readonly requirement: ContrastRequirement;
  readonly usage: string;
}

/** The passdown 2.3 contrast table, one entry per foreground and background combination. */
export const PASSDOWN_CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    foreground: "ink",
    background: "canvas",
    publishedRatio: 16.74,
    requirement: "aaa-text",
    usage: "Primary text on the page",
  },
  {
    foreground: "ink",
    background: "surface",
    publishedRatio: 17.49,
    requirement: "aaa-text",
    usage: "Primary text on cards",
  },
  {
    foreground: "ink-muted",
    background: "canvas",
    publishedRatio: 4.59,
    requirement: "aa-text",
    usage: "Secondary text on the page",
  },
  {
    foreground: "ink-muted",
    background: "surface",
    publishedRatio: 4.8,
    requirement: "aa-text",
    usage: "Secondary text and control borders on cards",
  },
  {
    foreground: "accent",
    background: "surface",
    publishedRatio: 7.09,
    requirement: "aaa-text",
    usage: "Links and ghost buttons on cards",
  },
  {
    foreground: "accent",
    background: "canvas",
    publishedRatio: 6.79,
    requirement: "aa-text",
    usage: "Links on the page",
  },
  {
    foreground: "white",
    background: "accent",
    publishedRatio: 7.09,
    requirement: "aaa-text",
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
    publishedRatio: 7.86,
    requirement: "aaa-text",
    usage: "Ink text on the Snibbu sand chip",
  },
  {
    foreground: "ink-muted",
    background: "hairline",
    publishedRatio: 3.82,
    requirement: "aa-large-or-ui",
    usage: "Large text and icons only",
  },
  {
    foreground: "gain",
    background: "surface",
    publishedRatio: 6.29,
    requirement: "aa-text",
    usage: "Long, profit and doubling price text on cards",
  },
  {
    foreground: "gain",
    background: "canvas",
    publishedRatio: 6.03,
    requirement: "aa-text",
    usage: "Profit text on the page",
  },
  {
    foreground: "white",
    background: "gain",
    publishedRatio: 6.29,
    requirement: "aa-text",
    usage: "Label on a selected Long button",
  },
  {
    foreground: "loss",
    background: "surface",
    publishedRatio: 6.54,
    requirement: "aa-text",
    usage: "Short, losing PnL and liquidation text on cards",
  },
  {
    foreground: "loss",
    background: "canvas",
    publishedRatio: 6.27,
    requirement: "aa-text",
    usage: "Losing PnL text on the page",
  },
  {
    foreground: "white",
    background: "loss",
    publishedRatio: 6.54,
    requirement: "aa-text",
    usage: "Label on a selected Short button",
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
