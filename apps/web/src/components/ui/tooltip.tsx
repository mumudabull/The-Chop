"use client";

// File: apps/web/src/components/ui/tooltip.tsx
// Purpose: supplementary text on hover and keyboard focus (UTC times, "Not a trade signal" info, data
// source details). Meets WCAG 1.4.13: dismissible with Escape without moving focus, hoverable (the tooltip
// sits inside the hover area), and persistent until hover or focus leaves. Content must be supplementary:
// anything required to act lives in visible text, never only in a tooltip.

import { useEffect, useId, useState, type ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export type TooltipSide = "top" | "bottom";

/**
 * Horizontal anchoring. "center" centres the bubble on the trigger; "end" lines its right edge up with the
 * trigger's, for triggers near the right edge of the viewport (the DataChip in the top bar), so the bubble
 * never widens the page.
 */
export type TooltipAlign = "center" | "end";

/** Props the trigger element must spread so assistive technology reads the tooltip as its description. */
export interface TooltipTriggerProps {
  readonly "aria-describedby": string;
}

export interface TooltipProps {
  readonly content: ReactNode;
  /** Renders the trigger; it must be focusable (a button, link or element with tabIndex 0). */
  readonly children: (triggerProps: TooltipTriggerProps) => ReactNode;
  readonly side?: TooltipSide;
  readonly align?: TooltipAlign;
  readonly className?: string;
}

/**
 * The 8px offset is padding on the positioned wrapper, not a margin, so the gap between trigger and bubble
 * is part of the hover area and the pointer can move onto the tooltip without it closing (WCAG 1.4.13).
 */
const SIDE_CLASS_NAMES: Readonly<Record<TooltipSide, string>> = {
  top: "bottom-full pb-2",
  bottom: "top-full pt-2",
};

const ALIGN_CLASS_NAMES: Readonly<Record<TooltipAlign, string>> = {
  center: "left-1/2 -translate-x-1/2",
  end: "right-0",
};

export function Tooltip({
  content,
  children,
  side = "top",
  align = "center",
  className,
}: TooltipProps) {
  const tooltipId = useId();
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const isVisible = (isHovered || isFocused) && !isDismissed;

  // Escape dismisses from anywhere, as long as the tooltip is showing (WCAG 1.4.13 dismissible).
  useEffect(() => {
    if (!isVisible) {
      return undefined;
    }
    function handleDocumentKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.key === "Escape") {
        setIsDismissed(true);
      }
    }
    document.addEventListener("keydown", handleDocumentKeyDown);
    return () => {
      document.removeEventListener("keydown", handleDocumentKeyDown);
    };
  }, [isVisible]);

  return (
    <span
      className={joinClassNames("relative inline-flex", className)}
      onPointerEnter={() => {
        setIsHovered(true);
        setIsDismissed(false);
      }}
      onPointerLeave={() => {
        setIsHovered(false);
      }}
      onFocus={() => {
        setIsFocused(true);
        setIsDismissed(false);
      }}
      onBlur={() => {
        setIsFocused(false);
      }}
    >
      {children({ "aria-describedby": tooltipId })}
      {/* Always rendered so aria-describedby resolves; hidden visually until hover or focus. */}
      <span
        className={joinClassNames(
          "absolute z-20 w-max max-w-64",
          SIDE_CLASS_NAMES[side],
          ALIGN_CLASS_NAMES[align],
          isVisible ? "block" : "hidden",
        )}
      >
        <span
          id={tooltipId}
          role="tooltip"
          className="block rounded-chip border border-ink-muted bg-surface px-2 py-1 text-caption text-ink"
        >
          {content}
        </span>
      </span>
    </span>
  );
}
