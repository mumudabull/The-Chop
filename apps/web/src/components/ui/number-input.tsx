"use client";

// File: apps/web/src/components/ui/number-input.tsx
// Purpose: decimal amount input for collateral, prices and sizes. Values stay strings end to end so no
// floating point rounding happens while typing; input is restricted to digits and one decimal point, with
// an optional cap on decimals. Uses inputmode=decimal for the numeric keypad (passdown 2.7).

import { useId, type Ref } from "react";
import { joinClassNames } from "@/lib/class-names";
import { Field, getDescribedByIds, TEXT_CONTROL_CLASS_NAMES } from "./field";

/**
 * Normalises raw typed or pasted text into a decimal string, or returns null when it cannot be one.
 * Commas used as grouping separators are removed; a leading "." becomes "0.".
 */
export function normaliseDecimalInput(
  rawText: string,
  maximumFractionDigits: number,
): string | null {
  const withoutGrouping = rawText.replaceAll(",", "").trim();
  if (withoutGrouping === "") {
    return "";
  }
  if (!/^\d*\.?\d*$/.test(withoutGrouping)) {
    return null;
  }
  const [wholePart = "", fractionPart] = withoutGrouping.split(".");
  if (fractionPart !== undefined && fractionPart.length > maximumFractionDigits) {
    return null;
  }
  const normalisedWholePart = wholePart === "" && fractionPart !== undefined ? "0" : wholePart;
  if (maximumFractionDigits === 0 && fractionPart !== undefined) {
    return null;
  }
  return fractionPart === undefined
    ? normalisedWholePart
    : `${normalisedWholePart}.${fractionPart}`;
}

export interface NumberInputProps {
  readonly label: string;
  /** Current value as a decimal string ("" when empty). */
  readonly value: string;
  readonly onValueChange: (nextValue: string) => void;
  readonly maximumFractionDigits?: number;
  /** Unit shown inside the field's right edge, for example "USDC" or "%". */
  readonly unit?: string;
  readonly hideLabel?: boolean;
  readonly helperText?: string;
  readonly errorText?: string;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly name?: string;
  readonly containerClassName?: string;
  readonly ref?: Ref<HTMLInputElement>;
}

export function NumberInput({
  label,
  value,
  onValueChange,
  maximumFractionDigits = 6,
  unit,
  hideLabel,
  helperText,
  errorText,
  placeholder,
  disabled,
  name,
  containerClassName,
  ref,
}: NumberInputProps) {
  const baseId = useId();
  const fieldIds = {
    controlId: `${baseId}-control`,
    helperId: `${baseId}-helper`,
    errorId: `${baseId}-error`,
  };
  const unitId = `${baseId}-unit`;
  const describedByIds = [
    getDescribedByIds(fieldIds, helperText !== undefined, errorText !== undefined),
    unit !== undefined ? unitId : undefined,
  ]
    .filter((identifier): identifier is string => identifier !== undefined)
    .join(" ");

  return (
    <Field
      fieldIds={fieldIds}
      label={label}
      hideLabel={hideLabel ?? false}
      helperText={helperText}
      errorText={errorText}
      className={containerClassName}
    >
      <div className="relative">
        <input
          ref={ref}
          id={fieldIds.controlId}
          name={name}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={errorText !== undefined || undefined}
          aria-describedby={describedByIds === "" ? undefined : describedByIds}
          onChange={(event) => {
            const normalisedValue = normaliseDecimalInput(
              event.target.value,
              maximumFractionDigits,
            );
            // Rejected keystrokes leave the previous valid value in place.
            if (normalisedValue !== null) {
              onValueChange(normalisedValue);
            }
          }}
          className={joinClassNames(
            TEXT_CONTROL_CLASS_NAMES,
            "text-right",
            unit !== undefined && "pr-16",
          )}
        />
        {unit !== undefined ? (
          <span
            id={unitId}
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-caption text-ink-muted"
          >
            {unit}
          </span>
        ) : null}
      </div>
    </Field>
  );
}
