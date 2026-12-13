// File: apps/web/src/components/ui/skeleton.tsx
// Purpose: layout-matched loading placeholders (passdown 2.6: skeletons match the final layout so nothing
// shifts). Static hairline blocks, no shimmer or pulse. Each skeleton group announces one "Loading ..."
// label to assistive technology and hides the decorative blocks.

import type { ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";
import { DATA_LABEL_COPY } from "@/lib/interface-copy";

export interface SkeletonProps {
  /** Width and height utilities, for example "h-4 w-24". */
  readonly className?: string;
}

/** One placeholder block. Decorative: always used inside a SkeletonGroup that carries the label. */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={joinClassNames("block rounded-chip bg-hairline", className)}
    />
  );
}

export interface SkeletonGroupProps {
  /** What is loading, for example "positions"; read as "Loading positions". */
  readonly label: string;
  readonly children: ReactNode;
  readonly className?: string;
}

/** Wraps placeholder blocks with aria-busy and a single readable loading label. */
export function SkeletonGroup({ label, children, className }: SkeletonGroupProps) {
  return (
    <div aria-busy="true" className={className}>
      <span role="status" className="sr-only">
        {`${DATA_LABEL_COPY.loading} ${label}`}
      </span>
      {children}
    </div>
  );
}

export interface SkeletonTextProps {
  readonly lineCount?: number;
  readonly className?: string;
}

/** Placeholder for a paragraph: full-width lines with a shorter last line. */
export function SkeletonText({ lineCount = 3, className }: SkeletonTextProps) {
  return (
    <span aria-hidden="true" className={joinClassNames("flex flex-col gap-2", className)}>
      {Array.from({ length: lineCount }, (_unused, lineIndex) => (
        <Skeleton
          key={lineIndex}
          className={joinClassNames("h-3", lineIndex === lineCount - 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </span>
  );
}
