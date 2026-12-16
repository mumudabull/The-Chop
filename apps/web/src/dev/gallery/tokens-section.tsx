// File: apps/web/src/dev/gallery/tokens-section.tsx
// Purpose: DEVELOPMENT ONLY. Shows the U0 tokens: Section 4.3 colours, the passdown 2.3 contrast table
// computed live, the type scale, the 4px spacing steps and the radius scale.

import {
  COLOR_TOKEN_VALUES,
  CONTRAST_REQUIREMENT_MINIMUMS,
  getPairContrastRatio,
  PASSDOWN_CONTRAST_PAIRS,
  type ColorTokenName,
} from "@/dev/design-token-contrast";
import { GallerySection, Specimen } from "./gallery-section";

/** Swatch utilities written in full so Tailwind's scanner emits each one. */
const SWATCH_CLASS_NAMES: Readonly<Record<ColorTokenName, string>> = {
  white: "bg-white",
  canvas: "bg-canvas",
  surface: "bg-surface",
  hairline: "bg-hairline",
  "surface-raised": "bg-surface-raised",
  ink: "bg-ink",
  "ink-muted": "bg-ink-muted",
  accent: "bg-accent",
  "regime-snibbu": "bg-regime-snibbu",
  "regime-mumu": "bg-regime-mumu",
  "regime-bobo": "bg-regime-bobo",
  "regime-dodo": "bg-regime-dodo",
  // Gold scale for fills, and the warm shell lines and gold-ink text that go with it.
  "gold-50": "bg-gold-50",
  "gold-100": "bg-gold-100",
  "gold-200": "bg-gold-200",
  "gold-300": "bg-gold-300",
  "gold-400": "bg-gold-400",
  "gold-500": "bg-gold-500",
  "gold-600": "bg-gold-600",
  "gold-700": "bg-gold-700",
  "gold-line": "bg-gold-line",
  "gold-line-soft": "bg-gold-line-soft",
  "gold-ink": "bg-gold-ink",
  "gold-ink-soft": "bg-gold-ink-soft",
  "gold-online": "bg-gold-online",
};

const TYPE_SCALE_SPECIMENS = [
  { token: "text-display", className: "text-display", spec: "32 / 40, 600", sample: "58.4" },
  {
    token: "text-title",
    className: "text-title",
    spec: "20 / 28, 600",
    sample: "Page and modal titles",
  },
  {
    token: "text-heading",
    className: "text-heading",
    spec: "16 / 24, 600",
    sample: "Card headings and ticket sections",
  },
  {
    token: "text-body",
    className: "text-body",
    spec: "14 / 20, 400",
    sample: "Default body text for every screen.",
  },
  {
    token: "text-table",
    className: "text-table",
    spec: "13 / 18, 400",
    sample: "64,210.5   +1.20%   2,000 USDC",
  },
  {
    token: "text-caption",
    className: "text-caption",
    spec: "12 / 16, 400 to 500",
    sample: "Labels, helper text, timestamps",
  },
  { token: "text-price-lg", className: "text-price-lg", spec: "24 / 28, 600", sample: "64,210.5" },
] as const;

const SPACING_SPECIMENS = [
  { pixels: 4, className: "w-1" },
  { pixels: 8, className: "w-2" },
  { pixels: 12, className: "w-3" },
  { pixels: 16, className: "w-4" },
  { pixels: 24, className: "w-6" },
  { pixels: 32, className: "w-8" },
  { pixels: 48, className: "w-12" },
] as const;

const RADIUS_SPECIMENS = [
  { token: "rounded-card", pixels: "8px", use: "Cards", className: "rounded-card" },
  { token: "rounded-input", pixels: "8px", use: "Inputs and buttons", className: "rounded-input" },
  { token: "rounded-chip", pixels: "6px", use: "Chips and badges", className: "rounded-chip" },
  { token: "rounded-full", pixels: "999px", use: "Dots", className: "rounded-full" },
] as const;

export function TokensSection() {
  return (
    <GallerySection
      anchorId="tokens"
      title="Tokens"
      description="Colours are the ten Section 4.3 tokens plus white. Type scale, spacing and radius follow passdown 2.3. Tailwind's default palette, type sizes, radii and shadows are removed, so nothing else resolves."
    >
      <Specimen title="Colour tokens">
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          {(Object.keys(COLOR_TOKEN_VALUES) as ColorTokenName[]).map((tokenName) => (
            <li key={tokenName} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-8 shrink-0 rounded-chip border border-hairline ${SWATCH_CLASS_NAMES[tokenName]}`}
              />
              <span className="flex flex-col">
                <span className="text-caption font-medium">{tokenName}</span>
                <span className="text-caption text-ink-muted">{COLOR_TOKEN_VALUES[tokenName]}</span>
              </span>
            </li>
          ))}
        </ul>
      </Specimen>

      <Specimen
        title="Contrast table (passdown 2.3)"
        note="Ratios are computed from the tokens on every render; the unit test fails CI if any published value drifts or a pair drops below its level."
      >
        <div
          role="region"
          aria-label="Contrast table"
          tabIndex={0}
          className="relative overflow-x-auto"
        >
          <table className="w-full border-collapse text-table">
            <caption className="sr-only">Contrast ratios for token pairs</caption>
            <thead>
              <tr className="border-b border-hairline text-left text-caption text-ink-muted">
                <th scope="col" className="h-9 px-3 font-medium">
                  Pair
                </th>
                <th scope="col" className="h-9 px-3 font-medium">
                  Sample
                </th>
                <th scope="col" className="h-9 px-3 text-right font-medium">
                  Published
                </th>
                <th scope="col" className="h-9 px-3 text-right font-medium">
                  Computed
                </th>
                <th scope="col" className="h-9 px-3 font-medium">
                  Required
                </th>
                <th scope="col" className="h-9 px-3 font-medium">
                  Use
                </th>
              </tr>
            </thead>
            <tbody>
              {PASSDOWN_CONTRAST_PAIRS.map((pair) => {
                const computedRatio = getPairContrastRatio(pair);
                const meetsRequirement =
                  computedRatio >= CONTRAST_REQUIREMENT_MINIMUMS[pair.requirement];
                return (
                  <tr
                    key={`${pair.foreground}-${pair.background}`}
                    className="border-b border-hairline last:border-b-0"
                  >
                    <td className="h-9 px-3 whitespace-nowrap">
                      {pair.foreground} on {pair.background}
                    </td>
                    <td className="h-9 px-3">
                      {/* Swatch pair drawn as two blocks so a failing combination is never rendered as text. */}
                      <span
                        aria-hidden="true"
                        className="inline-flex overflow-hidden rounded-chip border border-hairline"
                      >
                        <span className={`size-5 ${SWATCH_CLASS_NAMES[pair.foreground]}`} />
                        <span className={`size-5 ${SWATCH_CLASS_NAMES[pair.background]}`} />
                      </span>
                    </td>
                    <td className="h-9 px-3 text-right">{pair.publishedRatio.toFixed(2)}</td>
                    <td className="h-9 px-3 text-right">{computedRatio.toFixed(2)}</td>
                    <td className="h-9 px-3 whitespace-nowrap">
                      {pair.requirement} {meetsRequirement ? "(holds)" : "(fails)"}
                    </td>
                    <td className="h-9 px-3 text-ink-muted">{pair.usage}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Specimen>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Specimen
          title="Type scale"
          note="Geist for text, Bricolage Grotesque for headings, tabular numerals, sentence case only."
        >
          <ul className="flex flex-col gap-3">
            {TYPE_SCALE_SPECIMENS.map((specimen) => (
              <li
                key={specimen.token}
                className="flex flex-col gap-0.5 border-b border-hairline pb-3 last:border-b-0 last:pb-0"
              >
                <span className="text-caption text-ink-muted">
                  {specimen.token} ({specimen.spec})
                </span>
                <span className={specimen.className}>{specimen.sample}</span>
              </li>
            ))}
          </ul>
        </Specimen>

        <div className="flex flex-col gap-4">
          <Specimen
            title="Spacing"
            note="4px base grid. Card padding 16 desktop, 12 phone. Rows 36 desktop, 44 touch."
          >
            <ul className="flex flex-col gap-2">
              {SPACING_SPECIMENS.map((specimen) => (
                <li key={specimen.pixels} className="flex items-center gap-3">
                  <span className="w-12 text-caption text-ink-muted">{specimen.pixels}px</span>
                  <span aria-hidden="true" className={`h-3 bg-accent ${specimen.className}`} />
                </li>
              ))}
            </ul>
          </Specimen>
          <Specimen title="Radius and depth" note="1px hairline borders, no shadows.">
            <ul className="flex flex-wrap gap-4">
              {RADIUS_SPECIMENS.map((specimen) => (
                <li key={specimen.token} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`size-10 border border-ink-muted bg-canvas ${specimen.className}`}
                  />
                  <span className="flex flex-col">
                    <span className="text-caption font-medium">{specimen.token}</span>
                    <span className="text-caption text-ink-muted">
                      {specimen.pixels}, {specimen.use}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </Specimen>
        </div>
      </div>
    </GallerySection>
  );
}
