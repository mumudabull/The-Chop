"use client";

// File: apps/web/src/components/trade/order-ticket/leverage-control.tsx
// Purpose: the ticket's leverage control (passdown 2.4 b, spec v1 3.2 item 6, and the degen ticket): a one-decimal
// numeric field with minus and plus steppers, a slider from 1x to the market's maximum (logarithmic when the maximum
// is above 20x, like Imperial's), three tier buttons derived from the market's own maximum (the last one is the
// maximum), a tick for the operator's leverage cap when one is set below the maximum, and, once leverage passes that
// cap, an inline note and the explicit "Proceed above my cap" checkbox. The track never changes colour with leverage.

import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { IconButton } from "@/components/ui/button";
import { Field, TEXT_CONTROL_CLASS_NAMES } from "@/components/ui/field";
import { Slider } from "@/components/ui/slider";
import { joinClassNames } from "@/lib/class-names";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import {
  formatLeverage,
  leverageMarks,
  leverageTiers,
  leverageToSliderStep,
  LEVERAGE_SLIDER_STEPS,
  roundLeverage,
  sliderStepToLeverage,
} from "@/lib/trading/order-ticket-math";

export interface LeverageControlProps {
  readonly leverage: number;
  readonly maximumLeverage: number;
  readonly leverageCap: number;
  readonly proceedAboveCap: boolean;
  readonly errorText: string | null;
  readonly disabled: boolean;
  readonly onLeverageChange: (leverage: number) => void;
  readonly onProceedAboveCapChange: (proceed: boolean) => void;
}

/** The field's text while the trader types; committed on blur or Enter so "1" on the way to "15" is not clamped. */
function useLeverageText(leverage: number) {
  const [editingText, setEditingText] = useState<string | null>(null);
  return {
    text: editingText ?? String(roundLeverage(leverage)),
    setEditingText,
  };
}

export function LeverageControl({
  leverage,
  maximumLeverage,
  leverageCap,
  proceedAboveCap,
  errorText,
  disabled,
  onLeverageChange,
  onProceedAboveCapChange,
}: LeverageControlProps) {
  const { text, setEditingText } = useLeverageText(leverage);
  const isAboveCap = leverage > leverageCap;
  const capIsOnTrack = leverageCap < maximumLeverage;
  const marks = leverageMarks(maximumLeverage);

  function commit(rawText: string): void {
    setEditingText(null);
    const value = Number(rawText);
    if (rawText === "" || !Number.isFinite(value)) {
      return;
    }
    onLeverageChange(Math.min(maximumLeverage, Math.max(1, roundLeverage(value))));
  }

  function step(delta: number): void {
    onLeverageChange(Math.min(maximumLeverage, Math.max(1, roundLeverage(leverage + delta))));
  }

  const baseId = useId();
  const fieldIds = {
    controlId: `${baseId}-control`,
    helperId: `${baseId}-helper`,
    errorId: `${baseId}-error`,
  };

  return (
    <div className="flex flex-col gap-2">
      <Field
        fieldIds={fieldIds}
        label={ORDER_TICKET_COPY.leverageLabel}
        errorText={errorText ?? undefined}
      >
        <div className="flex items-center gap-2">
          <IconButton
            icon={Minus}
            label={ORDER_TICKET_COPY.leverageDecrease}
            variant="secondary"
            disabled={disabled || leverage <= 1}
            onClick={() => {
              step(-1);
            }}
          />
          <div className="relative flex-1">
            <input
              id={fieldIds.controlId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={errorText !== null || undefined}
              aria-describedby={errorText !== null ? fieldIds.errorId : undefined}
              disabled={disabled}
              value={text}
              onChange={(event) => {
                const nextText = event.target.value.replaceAll(",", ".");
                if (/^\d*\.?\d?$/.test(nextText)) {
                  setEditingText(nextText);
                }
              }}
              onBlur={(event) => {
                commit(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  commit(event.currentTarget.value);
                }
              }}
              className={joinClassNames(TEXT_CONTROL_CLASS_NAMES, "pr-8 text-right")}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-caption text-ink-muted">
              x
            </span>
          </div>
          <IconButton
            icon={Plus}
            label={ORDER_TICKET_COPY.leverageIncrease}
            variant="secondary"
            disabled={disabled || leverage >= maximumLeverage}
            onClick={() => {
              step(1);
            }}
          />
        </div>
      </Field>
      <Slider
        label={ORDER_TICKET_COPY.leverageSliderLabel}
        value={leverageToSliderStep(leverage, maximumLeverage)}
        minimum={0}
        maximum={LEVERAGE_SLIDER_STEPS}
        step={1}
        disabled={disabled}
        formatValue={(sliderStep) =>
          formatLeverage(sliderStepToLeverage(sliderStep, maximumLeverage))
        }
        marks={marks.map((mark) => ({ value: mark.step, label: mark.label }))}
        {...(capIsOnTrack
          ? {
              capValue: leverageToSliderStep(leverageCap, maximumLeverage),
              capLabel: ORDER_TICKET_COPY.yourCap,
            }
          : {})}
        onValueChange={(sliderStep) => {
          onLeverageChange(sliderStepToLeverage(sliderStep, maximumLeverage));
        }}
      />
      <div
        className="grid grid-flow-col auto-cols-fr gap-2"
        role="group"
        aria-label={ORDER_TICKET_COPY.leverageTiersLabel}
      >
        {leverageTiers(maximumLeverage).map((tier) => {
          const isPressed = leverage === tier.leverage;
          const tierName = ORDER_TICKET_COPY.leverageTierName[tier.name];
          const leverageText = formatLeverage(tier.leverage);
          return (
            <button
              key={tier.name}
              type="button"
              aria-pressed={isPressed}
              aria-label={ORDER_TICKET_COPY.leverageTierAccessible(tierName, leverageText)}
              disabled={disabled}
              className={joinClassNames(
                "flex h-14 flex-col items-center justify-center rounded-input border transition-colors duration-150",
                isPressed
                  ? "border-ink bg-ink text-white"
                  : "border-ink-muted bg-surface text-ink hover:bg-canvas",
                "disabled:cursor-not-allowed disabled:border-hairline disabled:bg-canvas disabled:text-ink-muted",
              )}
              onClick={() => {
                onLeverageChange(tier.leverage);
              }}
            >
              <span className="text-heading tabular-nums">{leverageText}</span>
              <span className="text-caption font-medium">{tierName}</span>
            </button>
          );
        })}
      </div>
      {isAboveCap ? (
        <div className="flex flex-col gap-1 rounded-card border border-hairline bg-canvas p-2">
          <p className="text-caption text-ink">
            {ORDER_TICKET_COPY.aboveCapNote(formatLeverage(leverageCap))}
          </p>
          <Checkbox
            label={ORDER_TICKET_COPY.proceedAboveCap}
            checked={proceedAboveCap}
            disabled={disabled}
            onChange={(event) => {
              onProceedAboveCapChange(event.currentTarget.checked);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
