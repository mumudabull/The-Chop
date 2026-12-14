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
  SECONDS_PER_DAY,
  splitFinishedAndFormingCandles,
  toUtcDayStart,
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

/**
 * Finished days that must be present, back to back, for a market that trades every day: every sparkline
 * day's CHOP window (14 days plus the day before it, for the first true range) ends inside this span.
 */
export const CONTINUOUS_HISTORY_DAYS = CHOP_HISTORY_DAYS + CHOP_LENGTH_DAYS;

export const MISSING_DAY_REASON =
  "The price source is missing a recent day for this market, so no score is shown until it is filled.";

export type ContinuityCheckResult =
  | { readonly status: "continuous"; readonly finishedCandles: readonly DailyCandle[] }
  | { readonly status: "missing-recent-day" };

/**
 * For a market that trades every UTC day, checks that its finished candles have no missing day in the
 * scored span and that the newest one is yesterday's. A gap older than the scored span only drops the
 * candles before it, so the classifier never joins two non-adjacent days; the hysteresis and streaks
 * then restart after the gap, and a streak that reaches that point is marked approximate as usual.
 */
export function checkDailyContinuity(
  finishedCandles: readonly DailyCandle[],
  nowUnixSeconds: number,
): ContinuityCheckResult {
  const newestCandle = finishedCandles.at(-1);
  const yesterdayStart = toUtcDayStart(nowUnixSeconds) - SECONDS_PER_DAY;
  if (newestCandle?.dayStartUnixSeconds !== yesterdayStart) {
    return { status: "missing-recent-day" };
  }
  // Walk back from the newest candle to the first gap; normalized candles are sorted and deduplicated.
  let firstContiguousIndex = finishedCandles.length - 1;
  while (firstContiguousIndex > 0) {
    const candle = finishedCandles[firstContiguousIndex];
    const previousCandle = finishedCandles[firstContiguousIndex - 1];
    if (
      candle === undefined ||
      previousCandle === undefined ||
      candle.dayStartUnixSeconds - previousCandle.dayStartUnixSeconds !== SECONDS_PER_DAY
    ) {
      break;
    }
    firstContiguousIndex -= 1;
  }
  const contiguousCandles = finishedCandles.slice(firstContiguousIndex);
  const reachesSourceStart = firstContiguousIndex === 0;
  if (!reachesSourceStart && contiguousCandles.length < CONTINUOUS_HISTORY_DAYS) {
    return { status: "missing-recent-day" };
  }
  return { status: "continuous", finishedCandles: contiguousCandles };
}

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
  const split = splitFinishedAndFormingCandles(normalizedCandles, nowUnixSeconds);
  const { formingCandle } = split;
  let finishedCandles: readonly DailyCandle[] = split.finishedCandles;
  if (market.tradesEveryDay) {
    const continuity = checkDailyContinuity(finishedCandles, nowUnixSeconds);
    if (continuity.status === "missing-recent-day") {
      return { status: "unavailable", market, reason: MISSING_DAY_REASON };
    }
    finishedCandles = continuity.finishedCandles;
  }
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
