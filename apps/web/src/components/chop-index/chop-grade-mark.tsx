// File: apps/web/src/components/chop-index/chop-grade-mark.tsx
// Purpose: ChopGradeMark, the A to D CHOP grade shown as a letter in a square outline, with its name
// beside it when asked. Grades are neutral ink on surface: they describe choppiness, so they never take
// a regime colour, a gain/loss colour or the accent. Screen readers hear "CHOP grade A, deep chop".

import { getChopGradeDefinition, type ChopGradeLetter } from "@/lib/chop-index/chop-grade";
import { joinClassNames } from "@/lib/class-names";
import { DATA_LABEL_COPY } from "@/lib/interface-copy";

export type ChopGradeMarkSize = "compact" | "large";

const SIZE_CLASS_NAMES: Readonly<Record<ChopGradeMarkSize, string>> = {
  compact: "size-7 text-heading",
  large: "size-14 text-display",
};

export interface ChopGradeMarkProps {
  /** Null renders an outlined dash for "no grade". */
  readonly grade: ChopGradeLetter | null;
  readonly size?: ChopGradeMarkSize;
  /**
   * Shows the grade's short name ("Deep chop") after the letter: always, never, or only from 1280px where
   * the market table has room for it.
   */
  readonly showName?: boolean | "wide-only";
  readonly className?: string;
}

export function ChopGradeMark({
  grade,
  size = "compact",
  showName = false,
  className,
}: ChopGradeMarkProps) {
  const gradeDefinition = grade === null ? null : getChopGradeDefinition(grade);
  return (
    <span className={joinClassNames("inline-flex items-center gap-2", className)}>
      <span
        aria-hidden="true"
        className={joinClassNames(
          "inline-flex shrink-0 items-center justify-center rounded-chip border border-ink-muted bg-surface font-semibold text-ink",
          SIZE_CLASS_NAMES[size],
          gradeDefinition === null ? "text-ink-muted" : null,
        )}
      >
        {gradeDefinition?.letter ?? "-"}
      </span>
      <span className="sr-only">
        {gradeDefinition === null
          ? `CHOP grade ${DATA_LABEL_COPY.notAvailable.toLowerCase()}`
          : `CHOP grade ${gradeDefinition.letter}, ${gradeDefinition.name.toLowerCase()}`}
      </span>
      {showName !== false && gradeDefinition !== null ? (
        <span
          aria-hidden="true"
          className={joinClassNames(
            "text-body font-medium whitespace-nowrap text-ink",
            showName === "wide-only" ? "hidden xl:inline" : null,
          )}
        >
          {gradeDefinition.name}
        </span>
      ) : null}
    </span>
  );
}
