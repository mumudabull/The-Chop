// File: apps/web/src/components/ui/number-text.tsx
// Purpose: NumberText, PriceText, PercentText and SignedNumberText (passdown 2.3 and 2.5). All numbers are
// tabular, right-aligned by their container, and formatted by lib/number-format. Gain and loss are carried
// by the sign, a 14px arrow icon and a visually hidden "gain" / "loss" word, never by colour: the owner
// has not approved a gain/loss colour pair (passdown 2.10, decision 3), and regime colours are off limits.

import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { joinClassNames } from "@/lib/class-names";
import { DATA_LABEL_COPY } from "@/lib/interface-copy";
import {
  formatNumber,
  formatPercent,
  formatPrice,
  formatSignedNumber,
  getSignDirection,
} from "@/lib/number-format";

interface NumericTextBaseProps {
  /** Optional text after the number, for example "USDC" or "x". */
  readonly unit?: string;
  readonly className?: string;
}

/** Shown when a value is missing or not a finite number, so a bad datum never crashes a table. */
function UnavailableValue({ className }: { readonly className?: string | undefined }) {
  return (
    <span className={joinClassNames("text-ink-muted tabular-nums", className)}>
      <span aria-hidden="true">n/a</span>
      <span className="sr-only">{DATA_LABEL_COPY.notAvailable}</span>
    </span>
  );
}

function UnitSuffix({ unit }: { readonly unit: string | undefined }) {
  return unit !== undefined ? <span className="ml-1 text-ink-muted">{unit}</span> : null;
}

export interface NumberTextProps extends NumericTextBaseProps {
  readonly value: number | null | undefined;
  readonly minimumFractionDigits?: number;
  readonly maximumFractionDigits?: number;
}

/** Plain grouped number for sizes and counts, for example "2,000 USDC". */
export function NumberText({
  value,
  minimumFractionDigits = 0,
  maximumFractionDigits = minimumFractionDigits,
  unit,
  className,
}: NumberTextProps) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <UnavailableValue className={className} />;
  }
  return (
    <span className={joinClassNames("tabular-nums whitespace-nowrap", className)}>
      {formatNumber(value, minimumFractionDigits, maximumFractionDigits)}
      <UnitSuffix unit={unit} />
    </span>
  );
}

export interface PriceTextProps extends NumericTextBaseProps {
  readonly value: number | null | undefined;
  /** Decimals for this market's tick size. */
  readonly fractionDigits: number;
  /** "large" is the 24px market header mark price (text-price-lg). */
  readonly size?: "default" | "large";
}

/** Price with the market's fixed precision, for example "64,210.5". */
export function PriceText({
  value,
  fractionDigits,
  size = "default",
  unit,
  className,
}: PriceTextProps) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <UnavailableValue className={className} />;
  }
  return (
    <span
      className={joinClassNames(
        "tabular-nums whitespace-nowrap",
        size === "large" && "text-price-lg",
        className,
      )}
    >
      {formatPrice(value, fractionDigits)}
      <UnitSuffix unit={unit} />
    </span>
  );
}

export interface PercentTextProps {
  /** Percent points: 1.2 renders "1.2%". */
  readonly value: number | null | undefined;
  readonly fractionDigits?: number;
  /** Adds "+" to positive values, for 24h change, funding and distance to liquidation. */
  readonly isSigned?: boolean;
  readonly className?: string;
}

/** Percentage in ink; signed values carry their sign only, never a colour. */
export function PercentText({
  value,
  fractionDigits = 2,
  isSigned = false,
  className,
}: PercentTextProps) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <UnavailableValue className={className} />;
  }
  return (
    <span className={joinClassNames("tabular-nums whitespace-nowrap", className)}>
      {formatPercent(value, fractionDigits, isSigned)}
    </span>
  );
}

export interface SignedNumberTextProps extends NumericTextBaseProps {
  readonly value: number | null | undefined;
  readonly fractionDigits?: number;
  /** Shows the arrow icon and hidden gain/loss word. Turn off in dense cells where the sign is enough. */
  readonly showDirectionIcon?: boolean;
}

/**
 * Signed amount for PnL and funding ("+12.40", "-8.15") in ink, with an arrow-up-right or
 * arrow-down-right icon at 14px and a visually hidden "gain" or "loss" label.
 */
export function SignedNumberText({
  value,
  fractionDigits = 2,
  showDirectionIcon = true,
  unit,
  className,
}: SignedNumberTextProps) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <UnavailableValue className={className} />;
  }
  const direction = getSignDirection(value, fractionDigits);
  const DirectionIcon =
    direction === "gain" ? ArrowUpRight : direction === "loss" ? ArrowDownRight : null;
  return (
    <span
      className={joinClassNames(
        "inline-flex items-center gap-0.5 text-ink tabular-nums whitespace-nowrap",
        className,
      )}
    >
      {showDirectionIcon && DirectionIcon !== null ? (
        <DirectionIcon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
      ) : null}
      <span>{formatSignedNumber(value, fractionDigits)}</span>
      <UnitSuffix unit={unit} />
      {direction !== "flat" ? (
        <span className="sr-only">
          {direction === "gain" ? DATA_LABEL_COPY.gain : DATA_LABEL_COPY.loss}
        </span>
      ) : null}
    </span>
  );
}
