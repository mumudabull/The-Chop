// File: apps/web/src/components/ui/field.tsx
// Purpose: shared label, helper and error layout for every form control, so labels, descriptions and
// error messages are wired to their control with the same ids and spacing everywhere.

import type { ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface FieldIds {
  readonly controlId: string;
  readonly helperId: string;
  readonly errorId: string;
}

/** Builds the aria-describedby value from whichever helper and error texts are present. */
export function getDescribedByIds(
  fieldIds: FieldIds,
  hasHelperText: boolean,
  hasErrorText: boolean,
): string | undefined {
  const describedByIds = [
    hasHelperText ? fieldIds.helperId : undefined,
    hasErrorText ? fieldIds.errorId : undefined,
  ].filter((identifier): identifier is string => identifier !== undefined);
  return describedByIds.length > 0 ? describedByIds.join(" ") : undefined;
}

export interface FieldProps {
  readonly fieldIds: FieldIds;
  readonly label: string;
  /** Hides the label visually while keeping it for assistive technology. */
  readonly hideLabel?: boolean;
  readonly helperText?: string | undefined;
  readonly errorText?: string | undefined;
  /** Content shown on the label row's right side, for example the current slider value. */
  readonly labelAccessory?: ReactNode;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}

export function Field({
  fieldIds,
  label,
  hideLabel = false,
  helperText,
  errorText,
  labelAccessory,
  className,
  children,
}: FieldProps) {
  return (
    <div className={joinClassNames("flex flex-col gap-1", className)}>
      <div
        className={joinClassNames(
          "flex items-baseline justify-between gap-2",
          hideLabel && "sr-only",
        )}
      >
        <label htmlFor={fieldIds.controlId} className="text-caption font-medium text-ink">
          {label}
        </label>
        {labelAccessory}
      </div>
      {children}
      {helperText !== undefined ? (
        <p id={fieldIds.helperId} className="text-caption text-ink-muted">
          {helperText}
        </p>
      ) : null}
      {errorText !== undefined ? (
        <p id={fieldIds.errorId} className="text-caption font-medium text-ink">
          {errorText}
        </p>
      ) : null}
    </div>
  );
}

/** Border, radius, height and focus styling shared by text-like inputs (passdown 2.3 interactive borders). */
export const TEXT_CONTROL_CLASS_NAMES =
  "h-11 w-full rounded-input border border-ink-muted bg-surface px-3 text-body text-ink placeholder:text-ink-muted md:h-9 disabled:cursor-not-allowed disabled:border-hairline disabled:bg-canvas disabled:text-ink-muted aria-invalid:border-ink aria-invalid:border-2";
