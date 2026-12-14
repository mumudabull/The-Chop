// File: apps/web/src/components/chop-grade/grade.ts
// Purpose: the CHOP grade. The score is the Choppiness Index, length 14, on daily mark candles. Letters
// and tier names describe that score. Regimes follow plan section 1 (Snibbu entry 61.8, exit 50) plus the
// standard 38.2 trend line. Nothing here is a trade signal. T8 should call gradeMarkCandles on real
// candles; this module does not fetch prices.

import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE, type RegimeLabel } from "@/lib/regimes";

/** Choppiness Index length, in finished daily candles. */
export const CHOP_PERIOD = 14;

/** Score at or above which the window is a clean trend (standard Choppiness Index trend line). */
export const TREND_SCORE = 38.2;

/** Score at or above which a crab-range window is called Locked crab. */
export const LOCKED_CRAB_SCORE = 80;

/** A day whose move is at least this many times the usual daily swing is a Dodo shock day. */
export const SHOCK_MULTIPLE = 3;

/**
 * Worked example used only by the labeled explainer graphic. It is not a market reading.
 * 72 sits in letter B, Crab range, which is past the Snibbu entry line.
 */
export const CHOP_GRADE_EXAMPLE_SCORE = 72;

/**
 * The seven CHOP board markets, in the same order as the MarketChip strip (plan section 6):
 * BTC, SOL, ETH, then SPY, QQQ, NVDA, TSLA. Catalog order, not a ranking.
 */
export const CHOP_GRADE_BOARD_SYMBOLS = [
  "BTC",
  "SOL",
  "ETH",
  "SPY",
  "QQQ",
  "NVDA",
  "TSLA",
] as const;

export type ChopLetter = "A" | "B" | "C" | "D" | "E" | "S";

export type DayDirection = "up" | "down" | "flat";

export interface ChopBand {
  readonly letter: Exclude<ChopLetter, "S">;
  readonly tierName: string;
  /** Inclusive lower bound of the band, after the score is rounded to one decimal. */
  readonly minScore: number;
}

/** High band first. The first band whose minScore the rounded score reaches is the letter. */
export const CHOP_BANDS: readonly ChopBand[] = [
  { letter: "A", tierName: "Locked crab", minScore: LOCKED_CRAB_SCORE },
  { letter: "B", tierName: "Crab range", minScore: SNIBBU_ENTRY_SCORE },
  { letter: "C", tierName: "Soft range", minScore: SNIBBU_EXIT_SCORE },
  { letter: "D", tierName: "Turning", minScore: TREND_SCORE },
  { letter: "E", tierName: "Trending", minScore: 0 },
];

export interface MarkCandle {
  readonly timeMs: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

export interface ChopDayInput {
  readonly score: number;
  readonly direction: DayDirection;
  /**
   * Whether the Snibbu range was already open before this day. A Dodo label does not clear it.
   * The range opens at 61.8 and stays open until the score falls below 50.
   */
  readonly inCrabRange: boolean;
  readonly isShock: boolean;
}

export interface ClassifiedChopDay {
  readonly score: number;
  readonly letter: ChopLetter;
  readonly tierName: string;
  readonly regime: RegimeLabel;
}

export interface ChopGrade extends ClassifiedChopDay {
  readonly streakDays: number;
  readonly direction: DayDirection;
}

/** Thrown when candle input cannot be graded. Too little history returns null instead. */
export class ChopGradeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChopGradeInputError";
  }
}

/** Clamps to 0..100 and rounds half away from zero to one decimal, matching the published thresholds. */
export function roundChopScore(score: number): number {
  if (!Number.isFinite(score)) {
    throw new ChopGradeInputError("score must be a finite number");
  }
  const clamped = Math.min(100, Math.max(0, score));
  return Math.round(clamped * 10) / 10;
}

export function bandForScore(score: number): ChopBand {
  const rounded = roundChopScore(score);
  for (const band of CHOP_BANDS) {
    if (rounded >= band.minScore) {
      return band;
    }
  }
  const trending = CHOP_BANDS[CHOP_BANDS.length - 1];
  if (trending === undefined) {
    throw new ChopGradeInputError("CHOP bands are empty");
  }
  return trending;
}

/**
 * Words for a band's score span. The upper end belongs to the next band up, except the top band,
 * which runs through 100.
 */
export function bandRangeLabel(band: ChopBand, higherMinimum: number | null): string {
  const lower = formatBandBound(band.minScore);
  if (higherMinimum === null) {
    return `${lower} to 100`;
  }
  return `${lower} up to ${formatBandBound(higherMinimum)}`;
}

function formatBandBound(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return value.toFixed(1);
}

export function classifyChopDay(input: ChopDayInput): ClassifiedChopDay {
  const score = roundChopScore(input.score);
  const band = bandForScore(score);
  const regime = regimeForDay(score, input.direction, input.inCrabRange, input.isShock);
  const letter: ChopLetter = input.isShock ? "S" : band.letter;
  return {
    score,
    letter,
    tierName: tierNameFor(letter, regime, band),
    regime,
  };
}

/**
 * Grades the latest finished day in a daily mark series.
 * Returns null when there are fewer than 16 candles (14 true ranges, plus one close before the
 * shock window). Candles must already be in time order.
 */
export function gradeMarkCandles(candles: readonly MarkCandle[]): ChopGrade | null {
  validateCandles(candles);
  const firstIndex = CHOP_PERIOD + 1;
  if (candles.length <= firstIndex) {
    return null;
  }
  let inCrabRange = false;
  let previousDisplayed: RegimeLabel | null = null;
  let streakDays = 0;
  let latest: ChopGrade | null = null;
  for (let index = firstIndex; index < candles.length; index += 1) {
    const direction = directionAt(candles, index);
    const score = chopScoreAt(candles, index);
    const wasInCrabRange = inCrabRange;
    const classified = classifyChopDay({
      score,
      direction,
      inCrabRange: wasInCrabRange,
      isShock: isShockDay(candles, index),
    });
    inCrabRange = crabRangeHolds(score, wasInCrabRange);
    if (
      classified.regime === "dodo" ||
      previousDisplayed === null ||
      previousDisplayed !== classified.regime
    ) {
      streakDays = 1;
    } else {
      streakDays += 1;
    }
    previousDisplayed = classified.regime;
    latest = { ...classified, streakDays, direction };
  }
  return latest;
}

/** Snibbu opens at 61.8 and stays open until the score falls below 50. A Dodo day does not close it. */
export function crabRangeHolds(score: number, wasInCrabRange: boolean): boolean {
  const rounded = roundChopScore(score);
  return rounded >= SNIBBU_ENTRY_SCORE || (wasInCrabRange && rounded >= SNIBBU_EXIT_SCORE);
}

function regimeForDay(
  score: number,
  direction: DayDirection,
  inCrabRange: boolean,
  isShock: boolean,
): RegimeLabel {
  if (isShock) {
    return "dodo";
  }
  if (crabRangeHolds(score, inCrabRange)) {
    return "snibbu";
  }
  switch (direction) {
    case "up":
      return "mumu";
    case "down":
    case "flat":
      return "bobo";
    default: {
      const unexpected: never = direction;
      throw new ChopGradeInputError(`unknown direction ${String(unexpected)}`);
    }
  }
}

function tierNameFor(letter: ChopLetter, regime: RegimeLabel, band: ChopBand): string {
  switch (letter) {
    case "S":
      return "Shock day";
    case "C":
      return regime === "snibbu" ? band.tierName : "Drift";
    case "A":
    case "B":
    case "D":
    case "E":
      return band.tierName;
    default: {
      const unexpected: never = letter;
      throw new ChopGradeInputError(`unknown letter ${String(unexpected)}`);
    }
  }
}

function validateCandles(candles: readonly MarkCandle[]): void {
  let previousTime: number | null = null;
  for (const candle of candles) {
    if (
      !Number.isFinite(candle.timeMs) ||
      !Number.isFinite(candle.high) ||
      !Number.isFinite(candle.low) ||
      !Number.isFinite(candle.close)
    ) {
      throw new ChopGradeInputError("candle fields must be finite numbers");
    }
    if (candle.close <= 0) {
      throw new ChopGradeInputError("close must be greater than zero");
    }
    if (candle.high < candle.low || candle.high < candle.close || candle.low > candle.close) {
      throw new ChopGradeInputError("high, low and close are out of order");
    }
    if (previousTime !== null && candle.timeMs <= previousTime) {
      throw new ChopGradeInputError("candles must be strictly increasing in time");
    }
    previousTime = candle.timeMs;
  }
}

function candleAt(candles: readonly MarkCandle[], index: number): MarkCandle {
  const candle = candles[index];
  if (candle === undefined) {
    throw new ChopGradeInputError(`missing candle at index ${String(index)}`);
  }
  return candle;
}

/** Standard Choppiness Index on the 14 true ranges ending at index. */
function chopScoreAt(candles: readonly MarkCandle[], index: number): number {
  let trueRangeSum = 0;
  let highest = Number.NEGATIVE_INFINITY;
  let lowest = Number.POSITIVE_INFINITY;
  for (let step = 0; step < CHOP_PERIOD; step += 1) {
    const candleIndex = index - CHOP_PERIOD + 1 + step;
    const candle = candleAt(candles, candleIndex);
    const previousClose = candleAt(candles, candleIndex - 1).close;
    const trueRange = Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
    trueRangeSum += trueRange;
    highest = Math.max(highest, candle.high);
    lowest = Math.min(lowest, candle.low);
  }
  const range = highest - lowest;
  if (range <= 0 || trueRangeSum <= 0) {
    return 100;
  }
  const raw = (100 * Math.log10(trueRangeSum / range)) / Math.log10(CHOP_PERIOD);
  return roundChopScore(raw);
}

function directionAt(candles: readonly MarkCandle[], index: number): DayDirection {
  const latest = candleAt(candles, index).close;
  const then = candleAt(candles, index - CHOP_PERIOD).close;
  if (latest > then) {
    return "up";
  }
  if (latest < then) {
    return "down";
  }
  return "flat";
}

/**
 * Usual swing is the median absolute close-to-close return of the previous 14 days.
 * A usual swing of zero makes any non-zero move a shock, because three times zero is zero.
 */
function isShockDay(candles: readonly MarkCandle[], index: number): boolean {
  const today = absoluteReturn(candleAt(candles, index).close, candleAt(candles, index - 1).close);
  const priorMoves: number[] = [];
  for (let dayIndex = index - CHOP_PERIOD; dayIndex <= index - 1; dayIndex += 1) {
    priorMoves.push(
      absoluteReturn(candleAt(candles, dayIndex).close, candleAt(candles, dayIndex - 1).close),
    );
  }
  const usual = median(priorMoves);
  return today > 0 && today >= SHOCK_MULTIPLE * usual;
}

function absoluteReturn(currentClose: number, previousClose: number): number {
  return Math.abs(currentClose - previousClose) / previousClose;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    const lower = sorted[mid - 1];
    const upper = sorted[mid];
    if (lower === undefined || upper === undefined) {
      throw new ChopGradeInputError("median of an empty list");
    }
    return (lower + upper) / 2;
  }
  const middle = sorted[mid];
  if (middle === undefined) {
    throw new ChopGradeInputError("median of an empty list");
  }
  return middle;
}
