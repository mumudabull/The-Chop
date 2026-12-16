// File: apps/web/src/components/ui/regime-badge.tsx
// Purpose: RegimeBadge and StreakLabel (passdown 2.3 regime badge anatomy). An 8px colour dot plus the
// regime label in ink, optional streak in ink-muted. Chip fill is surface with a 1px regime-colour border;
// Snibbu uses a full sand fill with ink text because sand fails as text colour (2.23:1). The label is always
// present so colour is never the only signal. Mascot glyphs replace the dot once the owner supplies art.
// Regime badges describe how a market has moved; they never sit on the order ticket or positions table.

import { joinClassNames } from "@/lib/class-names";
import { REGIME_DEFINITIONS, type RegimeLabel } from "@/lib/regimes";

/** Badge heights from the passdown: 16, 20 or 24px. */
export type RegimeBadgeSize = 16 | 20 | 24;

const BADGE_SIZE_CLASS_NAMES: Readonly<Record<RegimeBadgeSize, string>> = {
  16: "h-4 gap-1 px-1",
  20: "h-5 gap-1 px-1.5",
  24: "h-6 gap-1.5 px-2",
};

/** Border, fill and text per regime (sand carries gold-ink text). Full class names are written out so Tailwind's scanner emits them. */
const REGIME_CHIP_CLASS_NAMES: Readonly<Record<RegimeLabel, string>> = {
  snibbu: "border-regime-snibbu bg-regime-snibbu text-gold-ink",
  mumu: "border-regime-mumu bg-surface text-ink",
  bobo: "border-regime-bobo bg-surface text-ink",
  dodo: "border-regime-dodo bg-surface text-ink",
};

/** Dot colour per regime. On the sand chip the sand dot gets a gold-ink outline so it stays visible. */
const REGIME_DOT_CLASS_NAMES: Readonly<Record<RegimeLabel, string>> = {
  snibbu: "bg-regime-snibbu border border-gold-ink",
  mumu: "bg-regime-mumu",
  bobo: "bg-regime-bobo",
  dodo: "bg-regime-dodo",
};

export interface StreakLabelProps {
  /** Consecutive finished days with the same label, starting at 1. */
  readonly streakDays: number;
  readonly className?: string;
}

/** "day 25" in ink-muted. Streaks are whole days of 1 or more; anything else renders nothing. */
export function StreakLabel({ streakDays, className }: StreakLabelProps) {
  if (!Number.isInteger(streakDays) || streakDays < 1) {
    return null;
  }
  return (
    <span className={joinClassNames("text-caption text-ink-muted tabular-nums", className)}>
      day {streakDays}
    </span>
  );
}

export interface RegimeBadgeProps {
  readonly regime: RegimeLabel;
  readonly size?: RegimeBadgeSize;
  /** When set, a StreakLabel follows the chip. */
  readonly streakDays?: number;
  /** Dodo rows add "shock day" after the label (passdown 2.4 a). */
  readonly showSummary?: boolean;
  readonly className?: string;
}

export function RegimeBadge({
  regime,
  size = 20,
  streakDays,
  showSummary = false,
  className,
}: RegimeBadgeProps) {
  const regimeDefinition = REGIME_DEFINITIONS[regime];
  return (
    <span className={joinClassNames("inline-flex items-center gap-1.5", className)}>
      <span
        className={joinClassNames(
          "inline-flex items-center rounded-chip border text-caption font-medium whitespace-nowrap",
          BADGE_SIZE_CLASS_NAMES[size],
          REGIME_CHIP_CLASS_NAMES[regime],
        )}
      >
        <span
          aria-hidden="true"
          className={joinClassNames("size-2 shrink-0 rounded-full", REGIME_DOT_CLASS_NAMES[regime])}
        />
        <span>{regimeDefinition.mascotName}</span>
        {showSummary ? (
          <span className="font-normal">{regimeDefinition.summary.toLowerCase()}</span>
        ) : null}
      </span>
      {streakDays !== undefined ? <StreakLabel streakDays={streakDays} /> : null}
    </span>
  );
}
