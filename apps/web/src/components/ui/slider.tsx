"use client";

// File: apps/web/src/components/ui/slider.tsx
// Purpose: labelled range slider (leverage in the ticket, guardrail limits). A native range input carries
// keyboard, pointer and assistive technology behaviour; the visible hairline track, accent fill, optional
// "your cap" tick and value marks are drawn underneath it. No gradients are used for the fill.

import { useId } from "react";
import { joinClassNames } from "@/lib/class-names";
import { Field } from "./field";

export interface SliderMark {
  readonly value: number;
  readonly label: string;
}

export interface SliderProps {
  readonly label: string;
  readonly value: number;
  readonly onValueChange: (nextValue: number) => void;
  readonly minimum: number;
  readonly maximum: number;
  readonly step?: number;
  /** Formats the value for the visible readout and for aria-valuetext, for example "5x". */
  readonly formatValue?: (value: number) => string;
  /** Text labels under the track; visual only, the readout and aria-valuetext carry the value. */
  readonly marks?: readonly SliderMark[];
  /** A user-owned limit drawn as an ink tick on the track (Calm Guardrails leverage cap). */
  readonly capValue?: number;
  readonly capLabel?: string;
  readonly helperText?: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

/** Half the thumb width in pixels; the thumb centre travels from this offset to the width minus it. */
const THUMB_HALF_WIDTH_PX = 8;

/** Fraction from 0 to 1 of where a value sits on the track, clamped to the track ends. */
export function getTrackFraction(value: number, minimum: number, maximum: number): number {
  if (maximum <= minimum) {
    return 0;
  }
  return Math.min(1, Math.max(0, (value - minimum) / (maximum - minimum)));
}

/** CSS left offset matching the native thumb centre for a fraction of the track. */
function getThumbAlignedOffset(fraction: number): string {
  return `calc(${String(THUMB_HALF_WIDTH_PX)}px + (100% - ${String(THUMB_HALF_WIDTH_PX * 2)}px) * ${String(fraction)})`;
}

export function Slider({
  label,
  value,
  onValueChange,
  minimum,
  maximum,
  step = 1,
  formatValue = (rawValue) => String(rawValue),
  marks = [],
  capValue,
  capLabel = "Your cap",
  helperText,
  disabled = false,
  className,
}: SliderProps) {
  const baseId = useId();
  const fieldIds = {
    controlId: `${baseId}-control`,
    helperId: `${baseId}-helper`,
    errorId: `${baseId}-error`,
  };
  const valueFraction = getTrackFraction(value, minimum, maximum);
  const formattedValue = formatValue(value);
  const capFraction =
    capValue !== undefined ? getTrackFraction(capValue, minimum, maximum) : undefined;
  const valueText =
    capValue !== undefined && value > capValue
      ? `${formattedValue}, above ${capLabel.toLowerCase()} of ${formatValue(capValue)}`
      : formattedValue;

  return (
    <Field
      fieldIds={fieldIds}
      label={label}
      helperText={helperText}
      className={className}
      labelAccessory={
        <output htmlFor={fieldIds.controlId} className="text-body font-medium text-ink">
          {formattedValue}
        </output>
      }
    >
      <div className="relative flex h-11 items-center md:h-6">
        <div aria-hidden="true" className="absolute inset-x-2 h-1 rounded-full bg-hairline" />
        <div
          aria-hidden="true"
          className={joinClassNames(
            "absolute left-2 h-1 rounded-full",
            disabled ? "bg-ink-muted" : "bg-accent",
          )}
          style={{
            width: `calc((100% - ${String(THUMB_HALF_WIDTH_PX * 2)}px) * ${String(valueFraction)})`,
          }}
        />
        {capFraction !== undefined ? (
          <div
            aria-hidden="true"
            title={capLabel}
            className="absolute h-3 w-0.5 -translate-x-1/2 bg-ink"
            style={{ left: getThumbAlignedOffset(capFraction) }}
          />
        ) : null}
        <input
          id={fieldIds.controlId}
          type="range"
          min={minimum}
          max={maximum}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={valueText}
          aria-describedby={helperText !== undefined ? fieldIds.helperId : undefined}
          onChange={(event) => {
            onValueChange(Number(event.target.value));
          }}
          className="chop-range relative w-full cursor-pointer disabled:cursor-not-allowed"
        />
      </div>
      {marks.length > 0 || capFraction !== undefined ? (
        <div aria-hidden="true" className="relative h-4 text-caption text-ink-muted">
          {marks.map((mark) => {
            const markFraction = getTrackFraction(mark.value, minimum, maximum);
            return (
              <span
                key={mark.value}
                className={joinClassNames(
                  "absolute whitespace-nowrap",
                  getMarkLabelAlignmentClassName(markFraction),
                )}
                style={{ left: getThumbAlignedOffset(markFraction) }}
              >
                {mark.label}
              </span>
            );
          })}
        </div>
      ) : null}
    </Field>
  );
}

/**
 * Labels at either end of the track would hang past the slider's edge if centred on their tick, so the first is
 * left-aligned to its tick and the last right-aligned; every other label is centred.
 */
function getMarkLabelAlignmentClassName(trackFraction: number): string {
  if (trackFraction <= 0) {
    return "translate-x-0";
  }
  if (trackFraction >= 1) {
    return "-translate-x-full";
  }
  return "-translate-x-1/2";
}
