// File: apps/web/src/dev/gallery/preview-table.tsx
// Purpose: DEVELOPMENT ONLY. Minimal table used by the /dev/ui gallery to show table states (skeleton rows,
// last-known rows dimmed, sticky header and action column) before the real MarketTable and PositionsTable
// land in T7 and T9. Not exported to production code.

import type { ReactNode } from "react";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { joinClassNames } from "@/lib/class-names";

export interface PreviewColumn {
  readonly header: string;
  readonly isNumeric?: boolean;
}

export interface PreviewTableProps {
  /** Accessible name for the scrollable table region and caption. */
  readonly caption: string;
  readonly columns: readonly PreviewColumn[];
  readonly rows?: readonly (readonly ReactNode[])[];
  /** Renders this many skeleton rows instead of data rows, with real headers. */
  readonly skeletonRowCount?: number;
  /** Last-known data: rows render in ink-muted (never reduced opacity, which would fail contrast). */
  readonly isDimmed?: boolean;
  /** Makes the last column sticky, as the action column is on every real table. */
  readonly hasStickyActionColumn?: boolean;
}

export function PreviewTable({
  caption,
  columns,
  rows = [],
  skeletonRowCount,
  isDimmed = false,
  hasStickyActionColumn = false,
}: PreviewTableProps) {
  const lastColumnIndex = columns.length - 1;
  const stickyActionCellClassName = (columnIndex: number): string | false =>
    hasStickyActionColumn &&
    columnIndex === lastColumnIndex &&
    "sticky right-0 border-l border-hairline bg-surface";

  const table = (
    <table className="w-full border-collapse text-table">
      <caption className="sr-only">{caption}</caption>
      <thead className="sticky top-0 bg-surface">
        <tr className="border-b border-hairline">
          {columns.map((column, columnIndex) => (
            <th
              key={column.header}
              scope="col"
              className={joinClassNames(
                "h-9 px-3 text-caption font-medium whitespace-nowrap text-ink-muted",
                column.isNumeric === true ? "text-right" : "text-left",
                stickyActionCellClassName(columnIndex),
              )}
            >
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {skeletonRowCount !== undefined
          ? Array.from({ length: skeletonRowCount }, (_unused, rowIndex) => (
              <tr key={rowIndex} className="border-b border-hairline last:border-b-0">
                {columns.map((column, columnIndex) => (
                  <td
                    key={column.header}
                    className={joinClassNames(
                      "h-11 px-3 md:h-9",
                      stickyActionCellClassName(columnIndex),
                    )}
                  >
                    <Skeleton
                      className={joinClassNames(
                        "h-3",
                        column.isNumeric === true ? "ml-auto w-14" : "w-16",
                      )}
                    />
                  </td>
                ))}
              </tr>
            ))
          : rows.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                className={joinClassNames(
                  "border-b border-hairline last:border-b-0 hover:bg-canvas",
                  isDimmed ? "text-ink-muted" : "text-ink",
                )}
              >
                {row.map((cell, columnIndex) => (
                  <td
                    key={columnIndex}
                    className={joinClassNames(
                      "h-11 px-3 whitespace-nowrap md:h-9",
                      columns[columnIndex]?.isNumeric === true ? "text-right" : "text-left",
                      stickyActionCellClassName(columnIndex),
                    )}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
      </tbody>
    </table>
  );

  return (
    // Scrollable regions must be keyboard reachable (axe scrollable-region-focusable), so the wrapper takes focus.
    // "relative" makes the wrapper the containing block for visually hidden (absolutely positioned) cell text,
    // so that text is clipped with the table instead of widening the page.
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="relative max-h-80 overflow-auto rounded-card border border-hairline bg-surface"
    >
      {skeletonRowCount !== undefined ? (
        <SkeletonGroup label={caption}>{table}</SkeletonGroup>
      ) : (
        table
      )}
    </div>
  );
}
