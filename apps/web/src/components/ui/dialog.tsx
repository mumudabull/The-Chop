"use client";

// File: apps/web/src/components/ui/dialog.tsx
// Purpose: modal Dialog and BottomSheet built on the native <dialog> element opened with showModal(), which
// gives a real focus trap, an inert page behind it, Escape to close and a top-layer backdrop. Both restore
// focus to the element that opened them. The backdrop is ink at 40% (passdown 2.3); no shadows.

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";
import { IconButton } from "./button";

export type ModalPresentation = "dialog" | "bottom-sheet";

export interface ModalSurfaceProps {
  readonly isOpen: boolean;
  /** Called with false when the user closes it (Escape, close button, backdrop click). */
  readonly onOpenChange: (nextIsOpen: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
  /** Actions row pinned to the bottom, for example Cancel and Confirm. */
  readonly footer?: ReactNode;
  /** Blocks Escape and backdrop dismissal while an action is in flight (for example "Sending to Imperial"). */
  readonly isDismissible?: boolean;
}

const PRESENTATION_CLASS_NAMES: Readonly<Record<ModalPresentation, string>> = {
  dialog:
    "m-auto w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] rounded-card border border-hairline",
  // Bottom sheet: full width, pinned to the bottom, up to 85% of the viewport (passdown 2.4 b), hairline top border.
  "bottom-sheet":
    "mx-0 mt-auto mb-0 w-full max-w-none max-h-[85dvh] rounded-t-card border-t border-hairline",
};

function ModalSurface({
  presentation,
  isOpen,
  onOpenChange,
  title,
  description,
  children,
  footer,
  isDismissible = true,
}: ModalSurfaceProps & { readonly presentation: ModalPresentation }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  // Keep the native dialog's open state in sync with the isOpen prop.
  useEffect(() => {
    const dialogElement = dialogRef.current;
    if (dialogElement === null) {
      return;
    }
    if (isOpen && !dialogElement.open) {
      previouslyFocusedElementRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialogElement.showModal();
    } else if (!isOpen && dialogElement.open) {
      dialogElement.close();
    }
  }, [isOpen]);

  // If the component unmounts while open, close the native dialog so the page is not left inert.
  useEffect(() => {
    const dialogElement = dialogRef.current;
    return () => {
      if (dialogElement?.open === true) {
        dialogElement.close();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description !== undefined ? descriptionId : undefined}
      onCancel={(event) => {
        // Escape fires "cancel"; the parent decides whether the dialog closes.
        event.preventDefault();
        if (isDismissible) {
          onOpenChange(false);
        }
      }}
      onClose={() => {
        previouslyFocusedElementRef.current?.focus();
        previouslyFocusedElementRef.current = null;
        if (isOpen) {
          onOpenChange(false);
        }
      }}
      onClick={(event) => {
        // A click whose target is the dialog element itself landed on the backdrop, outside the panel.
        if (event.target === event.currentTarget && isDismissible) {
          onOpenChange(false);
        }
      }}
      className={joinClassNames(
        "border border-gold-line bg-surface p-0 text-ink shadow-card backdrop:bg-canvas/75 backdrop:backdrop-blur-sm open:flex open:flex-col",
        PRESENTATION_CLASS_NAMES[presentation],
      )}
    >
      <div className="flex items-start justify-between gap-4 border-b border-hairline px-4 py-3">
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-title">
            {title}
          </h2>
          {description !== undefined ? (
            <p id={descriptionId} className="text-body text-ink-muted">
              {description}
            </p>
          ) : null}
        </div>
        <IconButton
          icon={X}
          label="Close"
          disabled={!isDismissible}
          onClick={() => {
            onOpenChange(false);
          }}
        />
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>
      {footer !== undefined ? (
        <div className="flex flex-col-reverse gap-2 border-t border-hairline px-4 py-3 md:flex-row md:justify-end">
          {footer}
        </div>
      ) : null}
    </dialog>
  );
}

/** Centred modal dialog for confirmations and forms (connect wallet, deposit). */
export function Dialog(props: ModalSurfaceProps) {
  return <ModalSurface presentation="dialog" {...props} />;
}

/** Bottom sheet for phone and tablet flows (order ticket, session re-sign). */
export function BottomSheet(props: ModalSurfaceProps) {
  return <ModalSurface presentation="bottom-sheet" {...props} />;
}
