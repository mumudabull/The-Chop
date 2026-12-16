"use client";

// File: apps/web/src/components/trade/order-ticket/slippage-control.tsx
// Purpose: the slippage limit row (passdown 2.4 b, spec v1 3.2 item 7): "Slippage limit 1.0%" with an Edit button that
// opens presets (0.1%, 0.5%, 1.0%) and a custom percent field inline. Imperial measures the limit from the reference
// price sent with the order; a market order never fills worse than it (the fill rule line says so). The default comes
// from chop-api's config [Owner: Q11].

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/chip";
import { NumberInput } from "@/components/ui/number-input";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import {
  formatSlippage,
  SLIPPAGE_PRESETS_BPS,
  slippagePercentTextToBps,
} from "@/lib/trading/order-ticket-math";

export interface SlippageControlProps {
  readonly slippageBps: number;
  readonly disabled: boolean;
  readonly onSlippageChange: (slippageBps: number) => void;
}

export function SlippageControl({ slippageBps, disabled, onSlippageChange }: SlippageControlProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [customText, setCustomText] = useState("");
  const customBps = customText === "" ? null : slippagePercentTextToBps(customText);
  const customError =
    customText !== "" && customBps === null ? ORDER_TICKET_COPY.slippageCustomError : undefined;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-body">
        <span className="text-ink-muted">{ORDER_TICKET_COPY.slippageLabel}</span>
        <span className="flex items-center gap-2">
          <span className="tabular-nums">{formatSlippage(slippageBps)}</span>
          <Button
            variant="ghost"
            size="compact"
            disabled={disabled}
            aria-expanded={isEditing}
            onClick={() => {
              setIsEditing((wasEditing) => !wasEditing);
            }}
          >
            {isEditing ? ORDER_TICKET_COPY.slippageDone : ORDER_TICKET_COPY.slippageEdit}
          </Button>
        </span>
      </div>
      {isEditing ? (
        <div className="flex flex-col gap-2 rounded-card border border-hairline p-2">
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={ORDER_TICKET_COPY.slippagePresetsLabel}
          >
            {SLIPPAGE_PRESETS_BPS.map((presetBps) => (
              <ToggleChip
                key={presetBps}
                isPressed={slippageBps === presetBps}
                disabled={disabled}
                onClick={() => {
                  setCustomText("");
                  onSlippageChange(presetBps);
                }}
              >
                {formatSlippage(presetBps)}
              </ToggleChip>
            ))}
          </div>
          <NumberInput
            label={ORDER_TICKET_COPY.slippageCustomLabel}
            value={customText}
            unit="%"
            maximumFractionDigits={2}
            disabled={disabled}
            {...(customError === undefined ? {} : { errorText: customError })}
            onValueChange={(nextText) => {
              setCustomText(nextText);
              const nextBps = nextText === "" ? null : slippagePercentTextToBps(nextText);
              if (nextBps !== null) {
                onSlippageChange(nextBps);
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
