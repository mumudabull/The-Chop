// File: apps/web/src/components/chop-index/chop-score-sparkline.tsx
// Purpose: ChopScoreSparkline, the 30-day CHOP score line beside each market's score (passdown 2.4 a:
// "hairline + ink 1.5px, no fill"). The vertical axis is the fixed 0 to 100 CHOP scale, not the data's own
// range, so every market's line is comparable at a glance. A hairline marks 61.8, where grade A and the
// Snibbu range begin. Days with no score break the line instead of being joined across.

import { SNIBBU_ENTRY_SCORE } from "@/lib/regimes";
import { joinClassNames } from "@/lib/class-names";
import { formatNumber } from "@/lib/number-format";
import { CHOP_INDEX_COPY } from "@/lib/interface-copy";

const SPARKLINE_WIDTH = 96;
const SPARKLINE_HEIGHT = 28;
/** Keeps the 1.5px stroke inside the box at scores of exactly 0 or 100. */
const VERTICAL_PADDING = 2;

function scoreToY(score: number): number {
  const drawableHeight = SPARKLINE_HEIGHT - VERTICAL_PADDING * 2;
  return VERTICAL_PADDING + (1 - score / 100) * drawableHeight;
}

/** Splits the series into runs of consecutive scored days and returns one SVG points string per run. */
function buildPolylineRuns(scores: readonly (number | null)[]): string[] {
  const stepWidth = scores.length > 1 ? SPARKLINE_WIDTH / (scores.length - 1) : 0;
  const runs: string[] = [];
  let currentRun: string[] = [];
  scores.forEach((score, dayIndex) => {
    if (score === null) {
      if (currentRun.length > 0) {
        runs.push(currentRun.join(" "));
      }
      currentRun = [];
      return;
    }
    currentRun.push(`${(dayIndex * stepWidth).toFixed(2)},${scoreToY(score).toFixed(2)}`);
  });
  if (currentRun.length > 0) {
    runs.push(currentRun.join(" "));
  }
  return runs;
}

export interface ChopScoreSparklineProps {
  /** Daily scores, oldest first. */
  readonly scores: readonly (number | null)[];
  readonly className?: string;
}

export function ChopScoreSparkline({ scores, className }: ChopScoreSparklineProps) {
  const polylineRuns = buildPolylineRuns(scores);
  const scoredValues = scores.filter((score): score is number => score !== null);
  const firstScore = scoredValues[0];
  const lastScore = scoredValues.at(-1);
  const accessibleSummary =
    firstScore !== undefined && lastScore !== undefined
      ? `${CHOP_INDEX_COPY.sparklineDescriptionPrefix} ${String(scores.length)} days, from ${formatNumber(firstScore, 1, 1)} to ${formatNumber(lastScore, 1, 1)}`
      : `${CHOP_INDEX_COPY.sparklineDescriptionPrefix} ${String(scores.length)} days: no scores`;
  const lastPointY = lastScore !== undefined && scores.at(-1) !== null ? scoreToY(lastScore) : null;
  return (
    <svg
      role="img"
      aria-label={accessibleSummary}
      viewBox={`0 0 ${String(SPARKLINE_WIDTH)} ${String(SPARKLINE_HEIGHT)}`}
      width={SPARKLINE_WIDTH}
      height={SPARKLINE_HEIGHT}
      className={joinClassNames("shrink-0 overflow-visible", className)}
    >
      <line
        x1={0}
        x2={SPARKLINE_WIDTH}
        y1={scoreToY(SNIBBU_ENTRY_SCORE)}
        y2={scoreToY(SNIBBU_ENTRY_SCORE)}
        className="stroke-hairline"
        strokeWidth={1}
        strokeDasharray="2 2"
      />
      {polylineRuns.map((runPoints) => (
        <polyline
          key={runPoints}
          points={runPoints}
          fill="none"
          className="stroke-ink"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {lastPointY !== null ? (
        <circle cx={SPARKLINE_WIDTH} cy={lastPointY} r={2} className="fill-ink" />
      ) : null}
    </svg>
  );
}
