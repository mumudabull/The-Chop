"use client";

// File: apps/web/src/components/markets/flash-on-change.tsx
// Purpose: the passdown 2.3 value-change cue: when a live value changes, its cell tints with hairline for 120 ms.
// No colour, no glow, and nothing on first render; prefers-reduced-motion removes the animation globally
// (globals.css). The tint restarts by remounting a keyed span, so no timers are needed.

import { useState, type ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface FlashOnChangeProps {
  /** The value whose change triggers the tint, for example the mark price. */
  readonly value: number | null;
  readonly children: ReactNode;
  readonly className?: string;
  /** Names the value on the element (data-live-value), so browser audits can read one live value per row. */
  readonly valueName?: string;
}

interface TrackedValue {
  readonly value: number | null;
  readonly changeCount: number;
}

export function FlashOnChange({ value, children, className, valueName }: FlashOnChangeProps) {
  // React's "store information from previous renders" pattern: a changed value bumps the count during render,
  // and the new key remounts the span so the 120 ms animation plays again.
  const [trackedValue, setTrackedValue] = useState<TrackedValue>({ value, changeCount: 0 });
  if (trackedValue.value !== value) {
    setTrackedValue({ value, changeCount: trackedValue.changeCount + 1 });
  }
  return (
    <span
      key={trackedValue.changeCount}
      data-live-value={valueName}
      className={joinClassNames(
        "-mx-1 inline-block rounded-chip px-1",
        trackedValue.changeCount > 0 && "animate-value-flash",
        className,
      )}
    >
      {children}
    </span>
  );
}
