"use client";

// File: apps/web/src/components/ui/copy-button.tsx
// Purpose: copies a value (an address, Imperial's refusal text) to the clipboard and confirms the result in
// place and to screen readers. Never used for a $SNIBBU contract address: none may appear in the product.

import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { joinClassNames } from "@/lib/class-names";
import { getButtonClassNames, type ButtonSize, type ButtonVariant } from "./button";

type CopyStatus = "idle" | "copied" | "failed";

/** How long the confirmation stays visible before the button returns to its resting label. */
const COPY_FEEDBACK_DURATION_MS = 2000;

export interface CopyButtonProps {
  /** Text placed on the clipboard. */
  readonly value: string;
  /** Visible resting label, for example "Copy message". */
  readonly label: string;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly className?: string;
}

export function CopyButton({
  value,
  label,
  variant = "secondary",
  size = "compact",
  className,
}: CopyButtonProps) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  const resetTimerRef = useRef<number | undefined>(undefined);

  // Clear the pending reset if the button unmounts mid-feedback, so no state update lands on an unmounted tree.
  useEffect(() => {
    return () => {
      window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  async function handleCopy(): Promise<void> {
    window.clearTimeout(resetTimerRef.current);
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus("copied");
    } catch {
      // Clipboard access can be denied (permissions, insecure context); say so instead of failing silently.
      setCopyStatus("failed");
    }
    resetTimerRef.current = window.setTimeout(() => {
      setCopyStatus("idle");
    }, COPY_FEEDBACK_DURATION_MS);
  }

  const StatusIcon = copyStatus === "copied" ? Check : copyStatus === "failed" ? X : Copy;
  const visibleLabel =
    copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Copy failed" : label;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          void handleCopy();
        }}
        className={joinClassNames(getButtonClassNames(variant, size), className)}
      >
        <StatusIcon aria-hidden="true" className="size-4" strokeWidth={1.75} />
        <span>{visibleLabel}</span>
      </button>
      <span role="status" className="sr-only">
        {copyStatus === "copied"
          ? "Copied to clipboard"
          : copyStatus === "failed"
            ? "Could not copy to clipboard"
            : ""}
      </span>
    </>
  );
}
