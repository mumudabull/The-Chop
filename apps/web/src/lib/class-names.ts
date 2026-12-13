// File: apps/web/src/lib/class-names.ts
// Purpose: joins conditional Tailwind class names for UI primitives without pulling in a dependency.

/** A class name fragment: strings are kept, and false, null and undefined are dropped. */
export type ClassNameFragment = string | false | null | undefined;

/** Joins the truthy fragments with single spaces, in order. */
export function joinClassNames(...fragments: readonly ClassNameFragment[]): string {
  return fragments
    .filter((fragment): fragment is string => typeof fragment === "string" && fragment !== "")
    .join(" ");
}
