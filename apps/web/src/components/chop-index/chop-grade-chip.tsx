// File: apps/web/src/components/chop-index/chop-grade-chip.tsx
// Purpose: ChopGradeChip, the CHOP grade letter for the gold phone shell (design brief section 2): a 30px
// chip in market rows and a 64px tile on the CHOP Index card. Grade A takes the Snibbu sand fill (the
// only place a grade gets colour, matching the A band on the grade scale); B to D are white with an ink
// border. Ink on sand is about 8:1. Screen readers hear "CHOP grade A, deep chop", the same as ChopGradeMark.

import { getChopGradeDefinition, type ChopGradeLetter } from "@/lib/chop-index/chop-grade";
import { joinClassNames } from "@/lib/class-names";
import { DATA_LABEL_COPY } from "@/lib/interface-copy";

export type ChopGradeChipSize = "chip" | "tile";

const SIZE_CLASS_NAMES: Readonly<Record<ChopGradeChipSize, string>> = {
  chip: "size-[1.875rem] rounded-phone-chip border-2 text-phone-body",
  tile: "size-16 rounded-phone-control border-2 text-[2rem] leading-none shadow-phone-pill",
};

export interface ChopGradeChipProps {
  /** Null renders a dash for "no grade". */
  readonly grade: ChopGradeLetter | null;
  readonly size?: ChopGradeChipSize;
  readonly className?: string;
}

export function ChopGradeChip({ grade, size = "chip", className }: ChopGradeChipProps) {
  const gradeDefinition = grade === null ? null : getChopGradeDefinition(grade);
  return (
    <span className={joinClassNames("inline-flex shrink-0", className)}>
      <span
        aria-hidden="true"
        className={joinClassNames(
          "inline-flex items-center justify-center border-gold-ink font-black",
          SIZE_CLASS_NAMES[size],
          grade === "A" ? "bg-regime-snibbu text-gold-ink" : "bg-white text-gold-ink",
          gradeDefinition === null ? "border-gold-line text-gold-muted" : null,
        )}
      >
        {gradeDefinition?.letter ?? "-"}
      </span>
      <span className="sr-only">
        {gradeDefinition === null
          ? `CHOP grade ${DATA_LABEL_COPY.notAvailable.toLowerCase()}`
          : `CHOP grade ${gradeDefinition.letter}, ${gradeDefinition.name.toLowerCase()}`}
      </span>
    </span>
  );
}
