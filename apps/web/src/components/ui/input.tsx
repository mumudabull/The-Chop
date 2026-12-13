// File: apps/web/src/components/ui/input.tsx
// Purpose: labelled text input with helper and error text. Borders use ink-muted (4.8:1 on white) to meet
// WCAG 1.4.11; the 2px accent focus ring comes from the global :focus-visible rule.

import { useId, type InputHTMLAttributes, type Ref } from "react";
import { joinClassNames } from "@/lib/class-names";
import { Field, getDescribedByIds, TEXT_CONTROL_CLASS_NAMES } from "./field";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "size"> {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly helperText?: string;
  readonly errorText?: string;
  readonly containerClassName?: string;
  readonly ref?: Ref<HTMLInputElement>;
}

export function Input({
  label,
  hideLabel,
  helperText,
  errorText,
  containerClassName,
  className,
  type = "text",
  ref,
  ...inputAttributes
}: InputProps) {
  const baseId = useId();
  const fieldIds = {
    controlId: `${baseId}-control`,
    helperId: `${baseId}-helper`,
    errorId: `${baseId}-error`,
  };
  return (
    <Field
      fieldIds={fieldIds}
      label={label}
      hideLabel={hideLabel ?? false}
      helperText={helperText}
      errorText={errorText}
      className={containerClassName}
    >
      <input
        ref={ref}
        id={fieldIds.controlId}
        type={type}
        aria-invalid={errorText !== undefined || undefined}
        aria-describedby={getDescribedByIds(
          fieldIds,
          helperText !== undefined,
          errorText !== undefined,
        )}
        className={joinClassNames(TEXT_CONTROL_CLASS_NAMES, className)}
        {...inputAttributes}
      />
    </Field>
  );
}
