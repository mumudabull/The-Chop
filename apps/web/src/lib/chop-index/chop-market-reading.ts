// File: apps/web/src/lib/chop-index/chop-market-reading.ts
// Purpose: builds one market's CHOP reading from its daily candles: the latest finished day's score, grade,
// regime and streak (the official daily reading, plan section 4.2), the last 30 finished days for the
// sparkline, and a live preview of today's still-forming score, which is labelled as a preview and never
// changes the official grade, regime or streak.

import type { RegimeLabel } from "@/lib/regimes";
import { CHOP_LENGTH_DAYS, computeChoppinessAt } from "./choppiness-index";
import { gradeForChopScore, type ChopGradeLetter } from "./chop-grade";
import type { ChopIndexMarket } from "./chop-index-markets";
import {
  normalizeDailyCandles,
  splitFinishedAndFormingCandles,
  type DailyCandle,
} from "./daily-candles";
import { classifyDailyRegimes, type ClassifiedDay } from "./regime-classifier";

/** Finished days kept for the sparkline (plan section 4.2: "a small 30-day sparkline"). */
export const CHOP_HISTORY_DAYS = 30;

/** Minimum finished candles before a market can be scored: one CHOP window plus the day before it. */
export const MINIMUM_FINISHED_CANDLES = CHOP_LENGTH_DAYS + 1;

export interface GradedDay extends ClassifiedDay {
  /** Grade of this day's score, or null when the score is null. */
  readonly grade: ChopGradeLetter | null;
}

export interface ChopPreviewReading {
  /** Start of today's UTC day, the forming candle's day. */
  readonly dayStartUnixSeconds: number;
  readonly score: number;
  readonly grade: ChopGradeLetter;
}

export interface ChopMarketReading {
  readonly market: ChopIndexMarket;
  /** Latest finished day: the official reading. */
  readonly latestDay: GradedDay;
  /** Up to the last 30 finished days, oldest first, ending with latestDay. */
  readonly historyDays: readonly GradedDay[];
  /** Today's forming score, or null when the source has no candle for today yet. */
  readonly preview: ChopPreviewReading | null;
  readonly lastClose: number;
}

export type ChopMarketResult =
  | { readonly status: "ready"; readonly reading: ChopMarketReading }
  | {
      readonly status: "unavailable";
      readonly market: ChopIndexMarket;
      /** Plain sentence for the interface, never raw error text. */
      readonly reason: string;
    };

function toGradedDay(classifiedDay: ClassifiedDay): GradedDay {
  return {
    ...classifiedDay,
    grade: classifiedDay.score === null ? null : gradeForChopScore(classifiedDay.score).letter,
  };
}

/**
 * Today's preview score: the CHOP window ending on the forming candle. Returns null when there is no
 * forming candle, too little history, or the window has no range.
 */
function computePreview(
  finishedCandles: readonly DailyCandle[],
  formingCandle: DailyCandle | null,
): ChopPreviewReading | null {
  if (formingCandle === null || finishedCandles.length < CHOP_LENGTH_DAYS) {
    return null;
  }
  const candlesWithForming = [...finishedCandles, formingCandle];
  const previewReading = computeChoppinessAt(candlesWithForming, candlesWithForming.length - 1);
  if (previewReading.score === null) {
    return null;
  }
  return {
    dayStartUnixSeconds: formingCandle.dayStartUnixSeconds,
    score: previewReading.score,
    grade: gradeForChopScore(previewReading.score).letter,
  };
}

/** Builds the reading, or an unavailable result with a reason the interface can show. */
export function buildChopMarketReading(
  market: ChopIndexMarket,
  rawCandles: readonly DailyCandle[],
  nowUnixSeconds: number,
): ChopMarketResult {
  const normalizedCandles = normalizeDailyCandles(rawCandles);
  const { finishedCandles, formingCandle } = splitFinishedAndFormingCandles(
    normalizedCandles,
    nowUnixSeconds,
  );
  if (finishedCandles.length < MINIMUM_FINISHED_CANDLES) {
    return {
      status: "unavailable",
      market,
      reason: `Needs ${String(MINIMUM_FINISHED_CANDLES)} finished days of prices; the source returned ${String(finishedCandles.length)}.`,
    };
  }
  const classifiedDays = classifyDailyRegimes(finishedCandles);
  const historyDays = classifiedDays.slice(-CHOP_HISTORY_DAYS).map(toGradedDay);
  const latestDay = historyDays.at(-1);
  const lastFinishedCandle = finishedCandles.at(-1);
  if (latestDay === undefined || lastFinishedCandle === undefined) {
    return { status: "unavailable", market, reason: "No finished day could be scored." };
  }
  return {
    status: "ready",
    reading: {
      market,
      latestDay,
      historyDays,
      preview: computePreview(finishedCandles, formingCandle),
      lastClose: lastFinishedCandle.close,
    },
  };
}

/** Regime of the latest finished day, used by tests and summaries. */
export function latestRegime(reading: ChopMarketReading): RegimeLabel {
  return reading.latestDay.regime;
}
