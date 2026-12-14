// File: apps/web/src/lib/chop-index/regime-classifier.ts
// Purpose: turns a market's finished daily candles into one regime label and streak per day, following the
// rules in plan section 1 and lib/regimes.ts:
//   - Snibbu (crab range): the market enters when the CHOP score reaches 61.8 and stays until it falls
//     below 50. The gap between the two stops the label flickering around one line.
//   - Outside a range: Mumu when the 14-day move is up, Bobo when it is down.
//   - Dodo: a single day whose move is at least three times the normal daily swing. It lasts one day and
//     overrides the label for that day only; the range state underneath carries on.
//   - Streak: consecutive finished days with the same label. A label change or a Dodo day resets it to one.
// Every label is a backward-looking description, never a signal.

import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE, type RegimeLabel } from "@/lib/regimes";
import { averageTrueRangeBefore, CHOP_LENGTH_DAYS, computeChoppinessAt } from "./choppiness-index";
import type { DailyCandle } from "./daily-candles";

/** A Dodo day moves at least this many times the normal daily swing (plan section 1). */
export const DODO_SWING_MULTIPLE = 3;

export interface ClassifiedDay {
  readonly dayStartUnixSeconds: number;
  /** CHOP score of the 14 days ending this day, or null if the window had no range. */
  readonly score: number | null;
  readonly regime: RegimeLabel;
  /** Consecutive days with this label, counting this one. */
  readonly streakDays: number;
  /**
   * True when the streak runs back to the first day this series could classify, so the real streak may be
   * longer than the history fetched. The interface shows it as "day N+" rather than overstate precision.
   */
  readonly streakReachesHistoryStart: boolean;
  /** Close-to-close move this day, in percent of the previous close. */
  readonly dayMovePercent: number;
  /** Close-to-close move over the last 14 days, in percent. */
  readonly fourteenDayMovePercent: number;
}

/**
 * Snibbu range hysteresis: enter at the entry line, leave only below the exit line. A day with no score
 * (a flat window) leaves the state unchanged.
 */
export function nextSnibbuRangeState(isInSnibbuRange: boolean, score: number | null): boolean {
  if (score === null) {
    return isInSnibbuRange;
  }
  if (!isInSnibbuRange && score >= SNIBBU_ENTRY_SCORE) {
    return true;
  }
  if (isInSnibbuRange && score < SNIBBU_EXIT_SCORE) {
    return false;
  }
  return isInSnibbuRange;
}

/**
 * Direction of the 14-day move. [Assumption] The plan says "up" or "down" without a tie rule; an exactly
 * unchanged close keeps the previous directional label (Mumu when there is none), so a flat close never
 * flips the label on its own.
 */
function directionalLabel(
  currentClose: number,
  closeFourteenDaysEarlier: number,
  previousDirectionalLabel: "mumu" | "bobo" | null,
): "mumu" | "bobo" {
  if (currentClose > closeFourteenDaysEarlier) {
    return "mumu";
  }
  if (currentClose < closeFourteenDaysEarlier) {
    return "bobo";
  }
  return previousDirectionalLabel ?? "mumu";
}

/**
 * Classifies every finished day that has a full CHOP window behind it (the 15th candle onward).
 *
 * [Assumption] "Normal daily swing" is read as the 14-day average true range of the days before the day in
 * question, and a day's "move" as its close-to-close change. The day itself is excluded from the average
 * so a shock cannot dilute its own yardstick.
 *
 * The range state starts outside a range on the first classified day. With a long history (the source
 * fetches about a year) that start-up choice has no effect on the recent days the interface shows.
 */
export function classifyDailyRegimes(
  finishedCandles: readonly DailyCandle[],
  lengthDays: number = CHOP_LENGTH_DAYS,
): ClassifiedDay[] {
  const classifiedDays: ClassifiedDay[] = [];
  let isInSnibbuRange = false;
  let previousDirectionalLabel: "mumu" | "bobo" | null = null;
  let previousRegime: RegimeLabel | null = null;
  let previousStreakDays = 0;
  let streakReachesHistoryStart = true;

  for (let dayIndex = lengthDays; dayIndex < finishedCandles.length; dayIndex += 1) {
    const currentCandle = finishedCandles[dayIndex];
    const previousCandle = finishedCandles[dayIndex - 1];
    const candleFourteenDaysEarlier = finishedCandles[dayIndex - lengthDays];
    if (
      currentCandle === undefined ||
      previousCandle === undefined ||
      candleFourteenDaysEarlier === undefined
    ) {
      throw new RangeError(`Missing candle near index ${String(dayIndex)}`);
    }

    const { score } = computeChoppinessAt(finishedCandles, dayIndex, lengthDays);
    isInSnibbuRange = nextSnibbuRangeState(isInSnibbuRange, score);

    const direction = directionalLabel(
      currentCandle.close,
      candleFourteenDaysEarlier.close,
      previousDirectionalLabel,
    );
    previousDirectionalLabel = direction;

    const normalDailySwing = averageTrueRangeBefore(finishedCandles, dayIndex, lengthDays);
    const dayMoveAbsolute = Math.abs(currentCandle.close - previousCandle.close);
    const isDodoDay =
      normalDailySwing !== null &&
      normalDailySwing > 0 &&
      dayMoveAbsolute >= DODO_SWING_MULTIPLE * normalDailySwing;

    const regime: RegimeLabel = isDodoDay ? "dodo" : isInSnibbuRange ? "snibbu" : direction;
    const continuesStreak = regime === previousRegime && regime !== "dodo";
    const streakDays = continuesStreak ? previousStreakDays + 1 : 1;
    streakReachesHistoryStart = continuesStreak
      ? streakReachesHistoryStart
      : dayIndex === lengthDays;

    classifiedDays.push({
      dayStartUnixSeconds: currentCandle.dayStartUnixSeconds,
      score,
      regime,
      streakDays,
      streakReachesHistoryStart,
      dayMovePercent: ((currentCandle.close - previousCandle.close) / previousCandle.close) * 100,
      fourteenDayMovePercent:
        ((currentCandle.close - candleFourteenDaysEarlier.close) /
          candleFourteenDaysEarlier.close) *
        100,
    });
    previousRegime = regime;
    previousStreakDays = streakDays;
  }
  return classifiedDays;
}
