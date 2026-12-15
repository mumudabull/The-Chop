// File: apps/web/src/components/trade/order-ticket/review-row.tsx
// Purpose: one label and value row of the ticket's review block (a dt and dd pair), with an optional secondary line
// under the value (for example the liquidation distance) and an optional marker for values a fresh quote changed
// (spec v1 3.2: a 2 px accent bar on changed rows). Also the skeleton row used while a quote loads.

import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { joinClassNames } from "@/lib/class-names";

export interface ReviewRowProps {
  readonly label: ReactNode;
  readonly children: ReactNode;
  /** Second line under the value, in caption size. */
  readonly detail?: ReactNode;
  /** Marks the row as changed by a fresh quote since Review opened. */
  readonly isChanged?: boolean;
  readonly isEmphasized?: boolean;
}

export function ReviewRow({
  label,
  children,
  detail,
  isChanged = false,
  isEmphasized = false,
}: ReviewRowProps) {
  // A dl may hold only dt and dd inside each div, so the secondary line lives inside the dd.
  return (
    <div
      className={joinClassNames(
        // The negative margin pulls the 2 px change bar and its padding into the gutter, so labels align with fields.
        "-ml-2.5 flex items-baseline justify-between gap-3 border-l-2 pl-2 text-body",
        isChanged ? "border-l-accent" : "border-l-transparent",
      )}
    >
      <dt className="shrink-0 text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-right tabular-nums">
        <span className={joinClassNames("block", isEmphasized && "font-semibold")}>{children}</span>
        {detail !== undefined ? (
          <span className="block text-caption text-ink-muted">{detail}</span>
        ) : null}
      </dd>
    </div>
  );
}

/** A row-shaped placeholder: the real label and a 12 px bar where the value will be. */
export function ReviewRowSkeleton({ label }: { readonly label: ReactNode }) {
  return (
    <div className="-ml-2.5 flex items-baseline justify-between gap-3 border-l-2 border-l-transparent pl-2 text-body">
      <dt className="text-ink-muted">{label}</dt>
      <dd>
        <Skeleton className="h-3 w-16" />
      </dd>
    </div>
  );
}
