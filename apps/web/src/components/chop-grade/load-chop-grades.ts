// File: apps/web/src/components/chop-grade/load-chop-grades.ts
// Purpose: the only door the UI uses to read CHOP grades. T8 (the CHOP service) is what fills a ready
// result, from real Imperial mark candles via chop-api. T9 is the CHOP board that ranks from that
// service. Imperial's spec lists no candle path, and chop-api does not serve grades, so this returns
// unavailable. It never fabricates a score.

import type { RegimeLabel } from "@/lib/regimes";
import { CHOP_GRADE_COPY } from "./copy";
import type { ChopLetter } from "./grade";

export type ChopGradeUnavailableReason = "not_connected";

export interface ChopGradeReading {
  readonly symbol: string;
  readonly score: number;
  readonly letter: ChopLetter;
  readonly tierName: string;
  readonly regime: RegimeLabel;
  readonly streakDays: number;
}

export type ChopGradeResult =
  | {
      readonly status: "unavailable";
      readonly reason: ChopGradeUnavailableReason;
    }
  | {
      readonly status: "ready";
      /** ISO time of the last finished daily candle the grades used. */
      readonly asOf: string;
      readonly readings: readonly ChopGradeReading[];
    };

export type ChopMarketGradeResult =
  | {
      readonly status: "unavailable";
      readonly reason: ChopGradeUnavailableReason;
    }
  | { readonly status: "missing" }
  | { readonly status: "ready"; readonly reading: ChopGradeReading };

/**
 * Board of CHOP grades.
 * Replace the body when T8 serves grades. Keep the return type. Do not put sample readings here.
 */
export function loadChopGrades(): ChopGradeResult {
  return { status: "unavailable", reason: "not_connected" };
}

/** One market's grade, from the same source as the board. */
export function loadMarketGrade(symbol: string): ChopMarketGradeResult {
  const board = loadChopGrades();
  if (board.status === "unavailable") {
    return board;
  }
  const reading = board.readings.find((item) => item.symbol === symbol);
  if (reading === undefined) {
    return { status: "missing" };
  }
  return { status: "ready", reading };
}

/** One sentence per unavailable reason. Adding a reason fails the build until it has a sentence. */
const CHOP_GRADE_GAP_COPY = {
  not_connected: CHOP_GRADE_COPY.connectsWhenLive,
} as const satisfies Record<ChopGradeUnavailableReason, string>;

/** Sentence for an unavailable board or market. */
export function describeChopGradeGap(reason: ChopGradeUnavailableReason): string {
  return CHOP_GRADE_GAP_COPY[reason];
}

/** Highest CHOP score first. Ties break by symbol. This is not a profit ranking. */
export function rankChopReadings(
  readings: readonly ChopGradeReading[],
): readonly ChopGradeReading[] {
  return [...readings].sort((left, right) => {
    if (left.score !== right.score) {
      return right.score - left.score;
    }
    if (left.symbol < right.symbol) {
      return -1;
    }
    if (left.symbol > right.symbol) {
      return 1;
    }
    return 0;
  });
}
