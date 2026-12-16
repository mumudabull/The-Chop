"use client";

// File: apps/web/src/components/ui/segmented.tsx
// Purpose: single-choice segmented control (Long / Short, Isolated / Cross, order type). Built on native
// radio inputs inside a fieldset, so arrow keys, form semantics and screen reader announcements are native.
// Selection styling is neutral on purpose: accent fill with white text, never red or green (passdown 2.3).

import { useId } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface SegmentedOption<OptionValue extends string> {
  readonly value: OptionValue;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SegmentedProps<OptionValue extends string> {
  /** Group name read by assistive technology, for example "Order side". */
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly options: readonly SegmentedOption<OptionValue>[];
  readonly value: OptionValue;
  readonly onValueChange: (nextValue: OptionValue) => void;
  /** Stretches segments to fill the row, as in the order ticket. */
  readonly isFullWidth?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
}

export function Segmented<OptionValue extends string>({
  label,
  hideLabel = true,
  options,
  value,
  onValueChange,
  isFullWidth = false,
  disabled = false,
  className,
}: SegmentedProps<OptionValue>) {
  const groupName = useId();
  return (
    <fieldset disabled={disabled} className={joinClassNames("min-w-0", className)}>
      <legend className={hideLabel ? "sr-only" : "mb-1 text-caption font-medium text-ink"}>
        {label}
      </legend>
      <div
        className={joinClassNames(
          "gap-1 rounded-input border border-ink-muted bg-surface p-0.5",
          isFullWidth ? "grid auto-cols-fr grid-flow-col" : "inline-flex",
        )}
      >
        {options.map((option) => {
          const isSelected = option.value === value;
          return (
            <label
              key={option.value}
              className={joinClassNames(
                "relative flex h-10 cursor-pointer items-center justify-center rounded-chip px-3 text-body font-medium transition-colors duration-150 md:h-8",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-solid",
                "has-[:disabled]:cursor-not-allowed has-[:disabled]:text-ink-muted",
                isSelected ? "bg-accent text-gold-ink" : "text-ink hover:bg-canvas",
              )}
            >
              <input
                type="radio"
                name={groupName}
                value={option.value}
                checked={isSelected}
                disabled={option.disabled}
                onChange={() => {
                  onValueChange(option.value);
                }}
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
