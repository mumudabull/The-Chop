// File: apps/web/src/lib/chop-index/chop-grade.ts
// Purpose: the CHOP grade, a letter from A to D that buckets a 0 to 100 CHOP score on the same lines the
// trade chart's CHOP pane draws (61.8, 50 and 38.2, plan section 4.2 / T10). A is the most sideways, D the
// most one-directional. A grade describes how a market has moved; it is not a quality rating and never a
// buy or sell call (plan section 4.1), so the copy below never says "good", "bad", "strong" or "weak".

import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE } from "@/lib/regimes";

export type ChopGradeLetter = "A" | "B" | "C" | "D";

/** Lower CHOP line on the chart pane; below it a market has moved mostly one way. */
export const CHOP_TRENDING_LINE_SCORE = 38.2;

export interface ChopGradeDefinition {
  readonly letter: ChopGradeLetter;
  /** Inclusive lower bound of the score band. */
  readonly minimumScore: number;
  /** Exclusive upper bound (A's is 100, inclusive). */
  readonly maximumScore: number;
  /** Two or three words shown beside the letter. */
  readonly name: string;
  /** One factual sentence about what the band means. */
  readonly description: string;
}

// Ordered from A to D. Bands are contiguous and cover 0 to 100 exactly (checked in chop-grade.test.ts).
export const CHOP_GRADE_DEFINITIONS: readonly ChopGradeDefinition[] = [
  {
    letter: "A",
    minimumScore: SNIBBU_ENTRY_SCORE,
    maximumScore: 100,
    name: "Deep chop",
    description: `Score ${String(SNIBBU_ENTRY_SCORE)} or more: the market spent the last 14 days going back and forth inside its range.`,
  },
  {
    letter: "B",
    minimumScore: SNIBBU_EXIT_SCORE,
    maximumScore: SNIBBU_ENTRY_SCORE,
    name: "Choppy",
    description: `Score ${String(SNIBBU_EXIT_SCORE)} to ${String(SNIBBU_ENTRY_SCORE)}: more overlap than direction.`,
  },
  {
    letter: "C",
    minimumScore: CHOP_TRENDING_LINE_SCORE,
    maximumScore: SNIBBU_EXIT_SCORE,
    name: "Mixed",
    description: `Score ${String(CHOP_TRENDING_LINE_SCORE)} to ${String(SNIBBU_EXIT_SCORE)}: some direction, some overlap.`,
  },
  {
    letter: "D",
    minimumScore: 0,
    maximumScore: CHOP_TRENDING_LINE_SCORE,
    name: "Trending",
    description: `Score under ${String(CHOP_TRENDING_LINE_SCORE)}: the market moved mostly one way with little overlap.`,
  },
];

const GRADE_DEFINITIONS_BY_LETTER = new Map(
  CHOP_GRADE_DEFINITIONS.map((gradeDefinition) => [gradeDefinition.letter, gradeDefinition]),
);

/** Grade for a CHOP score. Throws for values outside 0 to 100 so a bad score never shows a grade. */
export function gradeForChopScore(score: number): ChopGradeDefinition {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new RangeError(`CHOP scores run from 0 to 100, got ${String(score)}`);
  }
  for (const gradeDefinition of CHOP_GRADE_DEFINITIONS) {
    if (score >= gradeDefinition.minimumScore) {
      return gradeDefinition;
    }
  }
  // Unreachable: D starts at 0. Kept so the function is total for the type checker.
  throw new RangeError(`No CHOP grade covers ${String(score)}`);
}

export function getChopGradeDefinition(letter: ChopGradeLetter): ChopGradeDefinition {
  const gradeDefinition = GRADE_DEFINITIONS_BY_LETTER.get(letter);
  if (gradeDefinition === undefined) {
    throw new RangeError(`Unknown CHOP grade ${letter}`);
  }
  return gradeDefinition;
}
