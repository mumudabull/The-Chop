// File: apps/web/src/lib/chop-index/daily-candles.ts
// Purpose: the daily candle type the CHOP Index is computed from, plus the checks and helpers every source
// goes through: UTC day alignment, ordering, de-duplication, sanity checks on prices, and the split between
// finished days (the official daily score) and the still-forming day (the live preview, plan section 4.2).

/** Seconds in one UTC day. Daily candles close at 00:00 UTC (plan section 1). */
export const SECONDS_PER_DAY = 86_400;

export interface DailyCandle {
  /** Start of the candle's UTC day, in Unix seconds (always a multiple of SECONDS_PER_DAY). */
  readonly dayStartUnixSeconds: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** Floors a Unix time in seconds to the start of its UTC day. */
export function toUtcDayStart(unixSeconds: number): number {
  return Math.floor(unixSeconds / SECONDS_PER_DAY) * SECONDS_PER_DAY;
}

/**
 * The 00:00 UTC moment a daily candle closes: the start of the next UTC day. A candle that opens on
 * Dec 11 closes at 00:00 UTC on Dec 12, so close dates shown to people use this, not the day start.
 */
export function closeTimeOfDay(dayStartUnixSeconds: number): number {
  return dayStartUnixSeconds + SECONDS_PER_DAY;
}

/** ISO date ("2026-12-13") of a UTC day start, used as a stable key and in tests. */
export function formatUtcDayKey(dayStartUnixSeconds: number): string {
  return new Date(dayStartUnixSeconds * 1000).toISOString().slice(0, 10);
}

/** Thrown when a source returns candles that cannot be trusted for scoring. */
export class DailyCandleValidationError extends Error {
  public override readonly name = "DailyCandleValidationError";
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/**
 * Validates, aligns, sorts and de-duplicates candles. Rules:
 * - every price is a positive finite number and high >= max(open, close), low <= min(open, close);
 * - times are aligned to the UTC day start (a source stamping bars at, say, 00:00:01 is floored);
 * - if two candles land on the same day the later one in the input wins, since sources append corrections.
 * A single bad candle rejects the whole series: a silently dropped day would shift every 14-day window.
 */
export function normalizeDailyCandles(rawCandles: readonly DailyCandle[]): DailyCandle[] {
  const candlesByDay = new Map<number, DailyCandle>();
  for (const rawCandle of rawCandles) {
    const { open, high, low, close } = rawCandle;
    if (![open, high, low, close].every(isPositiveFinite)) {
      throw new DailyCandleValidationError(
        `Candle at ${String(rawCandle.dayStartUnixSeconds)} has a missing, zero or negative price`,
      );
    }
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      throw new DailyCandleValidationError(
        `Candle at ${String(rawCandle.dayStartUnixSeconds)} has a high or low outside its open and close`,
      );
    }
    if (!Number.isFinite(rawCandle.dayStartUnixSeconds) || rawCandle.dayStartUnixSeconds < 0) {
      throw new DailyCandleValidationError("Candle has an invalid time");
    }
    const dayStartUnixSeconds = toUtcDayStart(rawCandle.dayStartUnixSeconds);
    candlesByDay.set(dayStartUnixSeconds, { dayStartUnixSeconds, open, high, low, close });
  }
  return [...candlesByDay.values()].sort(
    (firstCandle, secondCandle) =>
      firstCandle.dayStartUnixSeconds - secondCandle.dayStartUnixSeconds,
  );
}

export interface SplitDailyCandles {
  /** Candles whose UTC day has ended. Only these feed the official daily score, regime and streak. */
  readonly finishedCandles: readonly DailyCandle[];
  /** Today's still-forming candle, if the source returned one. Feeds the live preview only. */
  readonly formingCandle: DailyCandle | null;
}

/**
 * Splits normalized candles at `nowUnixSeconds`: a candle is finished once its day's 24 hours have passed.
 * Candles dated in the future (clock skew at the source) are dropped rather than trusted.
 */
export function splitFinishedAndFormingCandles(
  normalizedCandles: readonly DailyCandle[],
  nowUnixSeconds: number,
): SplitDailyCandles {
  const todayStartUnixSeconds = toUtcDayStart(nowUnixSeconds);
  const finishedCandles: DailyCandle[] = [];
  let formingCandle: DailyCandle | null = null;
  for (const candle of normalizedCandles) {
    if (candle.dayStartUnixSeconds < todayStartUnixSeconds) {
      finishedCandles.push(candle);
    } else if (candle.dayStartUnixSeconds === todayStartUnixSeconds) {
      formingCandle = candle;
    }
  }
  return { finishedCandles, formingCandle };
}
