// File: apps/web/src/components/ui/checkbox.tsx
// Purpose: labelled native checkbox, for example "Proceed above my cap" (passdown 2.4 b). The native
// control keeps keyboard and screen reader behaviour; accent-color applies the single accent.

import { useId, type InputHTMLAttributes, type Ref } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> {
  readonly label: string;
  readonly helperText?: string;
  readonly ref?: Ref<HTMLInputElement>;
}

export function Checkbox({ label, helperText, className, ref, ...inputAttributes }: CheckboxProps) {
  const baseId = useId();
  const controlId = `${baseId}-control`;
  const helperId = `${baseId}-helper`;
  return (
    <div className={joinClassNames("flex flex-col gap-0.5", className)}>
      {/* The label wraps the box so the whole row is the touch target: 44px tall on touch layouts. */}
      <label
        htmlFor={controlId}
        className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-ink md:min-h-6 has-[:disabled]:cursor-not-allowed has-[:disabled]:text-ink-muted"
      >
        <input
          ref={ref}
          id={controlId}
          type="checkbox"
          aria-describedby={helperText !== undefined ? helperId : undefined}
          className="size-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed"
          {...inputAttributes}
        />
        <span>{label}</span>
      </label>
      {helperText !== undefined ? (
        <p id={helperId} className="pl-6 text-caption text-ink-muted">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
