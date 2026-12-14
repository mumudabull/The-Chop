// File: apps/web/src/components/chop-grade/chop-scale.tsx
// Purpose: the CHOP score scale, 0 to 100, with the grade bands drawn as segments. A marker is drawn only
// when a caption is supplied, so a number is never shown without saying whether it is an example.

import { formatNumber } from "@/lib/number-format";
import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE } from "@/lib/regimes";
import { joinClassNames } from "@/lib/class-names";
import { CHOP_GRADE_COPY } from "./copy";
import { TREND_SCORE } from "./grade";

export interface ChopScaleProps {
  /** Position on the 0 to 100 scale. Ignored unless markerCaption is set. */
  readonly markerScore?: number;
  /** Visible caption that says what the marker is. Required for the marker to render. */
  readonly markerCaption?: string;
  readonly className?: string;
}

const CRAB_WIDTH = 100 - SNIBBU_ENTRY_SCORE;
const SOFT_WIDTH = SNIBBU_ENTRY_SCORE - SNIBBU_EXIT_SCORE;
const TURNING_WIDTH = SNIBBU_EXIT_SCORE - TREND_SCORE;

export function ChopScale({ markerScore, markerCaption, className }: ChopScaleProps) {
  const showMarker =
    markerCaption !== undefined &&
    markerScore !== undefined &&
    markerScore >= 0 &&
    markerScore <= 100;
  return (
    <figure className={joinClassNames("flex flex-col gap-2", className)}>
      {showMarker ? (
        <figcaption className="text-caption text-ink">{markerCaption}</figcaption>
      ) : (
        <figcaption className="text-caption text-ink-muted">
          {CHOP_GRADE_COPY.markerWaiting}
        </figcaption>
      )}
      <div className="relative">
        {showMarker ? (
          <div
            className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
            style={{ left: `${markerScore}%` }}
          >
            <span className="text-caption font-medium text-ink tabular-nums">
              {formatNumber(markerScore, 0, 1)}
            </span>
            <span aria-hidden="true" className="h-3 w-px bg-ink" />
          </div>
        ) : null}
        <div
          aria-hidden="true"
          className={joinClassNames(
            "flex h-3 overflow-hidden rounded-full border",
            showMarker && "mt-6",
          )}
        >
          <div className="bg-canvas" style={{ width: `${TREND_SCORE}%` }} />
          <div className="border-l bg-surface" style={{ width: `${TURNING_WIDTH}%` }} />
          <div
            className="border-l border-regime-snibbu bg-surface"
            style={{ width: `${SOFT_WIDTH}%` }}
          />
          <div className="border-l bg-regime-snibbu" style={{ width: `${CRAB_WIDTH}%` }} />
        </div>
      </div>
      <div className="relative hidden h-4 text-caption text-ink-muted tabular-nums sm:block">
        <span className="absolute left-0">0</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${TREND_SCORE}%` }}>
          {formatNumber(TREND_SCORE, 1)}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${SNIBBU_EXIT_SCORE}%` }}>
          {formatNumber(SNIBBU_EXIT_SCORE, 0)}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${SNIBBU_ENTRY_SCORE}%` }}>
          {formatNumber(SNIBBU_ENTRY_SCORE, 1)}
        </span>
        <span className="absolute right-0">100</span>
      </div>
    </figure>
  );
}
