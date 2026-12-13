// File: apps/web/src/components/transparency/detail-rows.tsx
// Purpose: label and value rows for the Transparency page (passdown 1.4 item 7: "read from the source,
// updated at"). A description list in a hairline card; rows stack on phones and sit side by side from
// 768px. Values are tabular so times and counts align.

import type { ReactNode } from "react";

export interface DetailRow {
  readonly label: string;
  readonly value: ReactNode;
}

export interface DetailRowsProps {
  readonly rows: readonly DetailRow[];
}

export function DetailRows({ rows }: DetailRowsProps) {
  return (
    <dl className="divide-y divide-hairline rounded-card border bg-surface">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex flex-col gap-1 px-3 py-3 md:flex-row md:items-baseline md:justify-between md:gap-6 md:px-4"
        >
          <dt className="text-body text-ink-muted">{row.label}</dt>
          <dd className="text-body text-ink tabular-nums md:text-right">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface TransparencySectionProps {
  readonly id: string;
  readonly heading: string;
  readonly description?: string;
  readonly children: ReactNode;
}

/** A titled section of the Transparency page with an anchor, so the DataChip can link to it. */
export function TransparencySection({
  id,
  heading,
  description,
  children,
}: TransparencySectionProps) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-heading">
          {heading}
        </h2>
        {description !== undefined ? (
          <p className="max-w-2xl text-body text-ink-muted">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}
