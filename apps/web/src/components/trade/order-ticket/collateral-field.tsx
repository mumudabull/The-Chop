// File: apps/web/src/components/trade/order-ticket/collateral-field.tsx
// Purpose: the collateral input (passdown v2 2.4 b, collateral first): the USDC committed as the position's margin,
// the profile's available USDC under it, and 25%, 50%, 75% and Max chips that fill a share of that balance (rounded
// down to the cent). The position size it produces is shown live in the review block. Signed out, the chips are
// hidden because there is no balance to take a share of.

import { ToggleChip } from "@/components/ui/chip";
import { NumberInput } from "@/components/ui/number-input";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import { collateralForShare, COLLATERAL_FRACTION_DIGITS } from "@/lib/trading/order-ticket-math";
import { formatUsd } from "@/lib/trading/ticket-format";

const SHARE_PERCENTS = [25, 50, 75, 100] as const;

export interface CollateralFieldProps {
  readonly collateralText: string;
  readonly availableUsd: number | null;
  /** True when signed in but the balance read failed. */
  readonly isAvailableUnknown: boolean;
  readonly errorText: string | null;
  readonly disabled: boolean;
  readonly onCollateralChange: (collateralText: string) => void;
}

export function CollateralField({
  collateralText,
  availableUsd,
  isAvailableUnknown,
  errorText,
  disabled,
  onCollateralChange,
}: CollateralFieldProps) {
  const helperParts: string[] = [];
  if (availableUsd !== null) {
    helperParts.push(ORDER_TICKET_COPY.available(formatUsd(availableUsd)));
  } else if (isAvailableUnknown) {
    helperParts.push(ORDER_TICKET_COPY.availableUnknown);
  }
  const helperText = helperParts.length > 0 ? helperParts.join(". ") : undefined;

  return (
    <div className="flex flex-col gap-2">
      <NumberInput
        label={ORDER_TICKET_COPY.collateralLabel}
        unit={ORDER_TICKET_COPY.collateralUnit}
        value={collateralText}
        maximumFractionDigits={COLLATERAL_FRACTION_DIGITS}
        placeholder="0.00"
        disabled={disabled}
        {...(helperText === undefined ? {} : { helperText })}
        {...(errorText === null ? {} : { errorText })}
        onValueChange={onCollateralChange}
      />
      {availableUsd !== null && availableUsd > 0 ? (
        <div className="grid grid-cols-4 gap-1.5">
          {SHARE_PERCENTS.map((percent) => {
            const shareText = collateralForShare(availableUsd, percent / 100);
            return (
              <ToggleChip
                key={percent}
                isPressed={shareText !== "" && shareText === collateralText}
                disabled={disabled || shareText === ""}
                aria-label={ORDER_TICKET_COPY.shareAccessibleLabel(percent)}
                className="justify-center"
                onClick={() => {
                  onCollateralChange(shareText);
                }}
              >
                {ORDER_TICKET_COPY.shareLabel(percent)}
              </ToggleChip>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
