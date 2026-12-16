"use client";

// File: apps/web/src/components/ui/confirm-button.tsx
// Purpose: two-step destructive control (passdown 2.4 c, Hermes pattern in a light skin). The first press
// arms the button and shows "Confirm ..." with a visible countdown; a second press within the window runs
// the action; otherwise it disarms. Armed state uses an ink fill, never red, because red would collide
// with regime meaning.

import { LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { joinClassNames } from "@/lib/class-names";
import type { ButtonSize } from "./button";

/** Default arming window from the passdown: "Confirm close" with a 3 second timer. */
export const DEFAULT_CONFIRM_WINDOW_SECONDS = 3;

export interface ConfirmButtonProps {
  /** Resting label, for example "Close". */
  readonly label: string;
  /** Armed label, for example "Confirm close". */
  readonly confirmLabel: string;
  /** Runs only after the second press. */
  readonly onConfirm: () => void;
  readonly confirmWindowSeconds?: number;
  readonly isLoading?: boolean;
  readonly disabled?: boolean;
  readonly size?: ButtonSize;
  /** Optional extra context for assistive technology, for example the market being closed. */
  readonly accessibleDescription?: string;
  readonly className?: string;
}

const SIZE_CLASS_NAMES: Readonly<Record<ButtonSize, string>> = {
  default: "h-11 px-4 md:h-9",
  compact: "h-9 px-3 md:h-8",
};

export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  confirmWindowSeconds = DEFAULT_CONFIRM_WINDOW_SECONDS,
  isLoading = false,
  disabled = false,
  size = "compact",
  accessibleDescription,
  className,
}: ConfirmButtonProps) {
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);
  const intervalRef = useRef<number | undefined>(undefined);
  // Deadline of the current arming window. The click handler checks it directly, so a delayed timer
  // (background-tab throttling, a busy main thread) can never let a late second press confirm.
  const armedUntilMsRef = useRef<number | null>(null);
  const isArmed = secondsRemaining !== null;
  const descriptionId = useId();

  function disarm(): void {
    window.clearInterval(intervalRef.current);
    intervalRef.current = undefined;
    armedUntilMsRef.current = null;
    setSecondsRemaining(null);
  }

  useEffect(() => {
    return () => {
      window.clearInterval(intervalRef.current);
    };
  }, []);

  function arm(): void {
    window.clearInterval(intervalRef.current);
    // The countdown is derived from a fixed deadline so a throttled background tab cannot stretch the window.
    const armedUntilMs = Date.now() + confirmWindowSeconds * 1000;
    armedUntilMsRef.current = armedUntilMs;
    setSecondsRemaining(confirmWindowSeconds);
    intervalRef.current = window.setInterval(() => {
      const remainingSeconds = Math.ceil((armedUntilMs - Date.now()) / 1000);
      if (remainingSeconds <= 0) {
        disarm();
      } else {
        setSecondsRemaining(remainingSeconds);
      }
    }, 250);
  }

  function handlePress(): void {
    const armedUntilMs = armedUntilMsRef.current;
    // A press after the deadline counts as a new first press, even if the timer has not caught up yet.
    if (armedUntilMs === null || Date.now() >= armedUntilMs) {
      arm();
      return;
    }
    disarm();
    onConfirm();
  }

  return (
    <>
      <button
        type="button"
        onClick={handlePress}
        onBlur={() => {
          // Moving focus away cancels the armed state so a stray later press cannot confirm.
          if (isArmed) {
            disarm();
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && isArmed) {
            event.stopPropagation();
            disarm();
          }
        }}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        aria-describedby={accessibleDescription !== undefined ? descriptionId : undefined}
        className={joinClassNames(
          "inline-flex shrink-0 items-center justify-center gap-2 rounded-input border text-body font-medium whitespace-nowrap transition-colors duration-150",
          SIZE_CLASS_NAMES[size],
          isArmed
            ? "border-ink bg-ink text-canvas"
            : "border-ink-muted bg-surface text-ink hover:bg-canvas",
          "disabled:cursor-not-allowed disabled:border-hairline disabled:bg-canvas disabled:text-ink-muted",
          className,
        )}
      >
        {isLoading ? (
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        ) : null}
        <span>{isArmed ? `${confirmLabel} (${String(secondsRemaining)})` : label}</span>
      </button>
      {accessibleDescription !== undefined ? (
        <span id={descriptionId} className="sr-only">
          {accessibleDescription}
        </span>
      ) : null}
      {/* Announced outside the button so the live text never becomes part of the button's name. */}
      <span role="status" className="sr-only">
        {isArmed ? `Press again within ${String(confirmWindowSeconds)} seconds to confirm.` : ""}
      </span>
    </>
  );
}
