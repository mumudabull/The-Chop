// File: apps/web/src/dev/design-token-contrast.test.ts
// Purpose: proves the passdown 2.3 contrast table still holds: globals.css defines exactly the mirrored
// colour tokens (no extra hues), every published ratio matches the computed one, and every pair meets
// its required WCAG level.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  COLOR_TOKEN_VALUES,
  CONTRAST_REQUIREMENT_MINIMUMS,
  getContrastRatio,
  getPairContrastRatio,
  PASSDOWN_CONTRAST_PAIRS,
  PHONE_GOLD_CONTRAST_PAIRS,
} from "./design-token-contrast";

const globalsCssText = readFileSync(
  fileURLToPath(new URL("../app/globals.css", import.meta.url)),
  "utf8",
);

/** Reads every "--color-name: #hex;" declaration from globals.css. */
function readCssColorTokens(cssText: string): Map<string, string> {
  const colorTokens = new Map<string, string>();
  for (const match of cssText.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    const [, tokenName = "", tokenValue = ""] = match;
    colorTokens.set(tokenName, tokenValue.toLowerCase());
  }
  return colorTokens;
}

describe("design token colours", () => {
  it("globals.css defines exactly the Section 4.3 colours mirrored for the contrast table", () => {
    const cssColorTokens = readCssColorTokens(globalsCssText);
    expect(Object.fromEntries(cssColorTokens)).toEqual(COLOR_TOKEN_VALUES);
  });

  it("keeps Tailwind's default palette removed", () => {
    expect(globalsCssText).toContain("--color-*: initial;");
  });
});

describe("passdown 2.3 contrast table", () => {
  it("computes the WCAG reference ratios for black and white", () => {
    expect(getContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(getContrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  it.each(PASSDOWN_CONTRAST_PAIRS)(
    "$foreground on $background matches the published $publishedRatio and meets $requirement",
    (pair) => {
      const computedRatio = getPairContrastRatio(pair);
      expect(Math.round(computedRatio * 100) / 100).toBe(pair.publishedRatio);
      expect(computedRatio).toBeGreaterThanOrEqual(CONTRAST_REQUIREMENT_MINIMUMS[pair.requirement]);
    },
  );

  it.each(PHONE_GOLD_CONTRAST_PAIRS)(
    "phone shell: $foreground on $background is $publishedRatio and meets $requirement",
    (pair) => {
      const computedRatio = getPairContrastRatio(pair);
      expect(Math.round(computedRatio * 100) / 100).toBe(pair.publishedRatio);
      expect(computedRatio).toBeGreaterThanOrEqual(CONTRAST_REQUIREMENT_MINIMUMS[pair.requirement]);
    },
  );

  it("paper text never sits on Snibbu sand, so the badge keeps gold-ink text on a sand fill", () => {
    expect(
      getContrastRatio(COLOR_TOKEN_VALUES.ink, COLOR_TOKEN_VALUES["regime-snibbu"]),
    ).toBeLessThan(CONTRAST_REQUIREMENT_MINIMUMS["aa-large-or-ui"]);
    expect(
      getContrastRatio(COLOR_TOKEN_VALUES["gold-ink"], COLOR_TOKEN_VALUES["regime-snibbu"]),
    ).toBeGreaterThanOrEqual(CONTRAST_REQUIREMENT_MINIMUMS["aaa-text"]);
  });
});
