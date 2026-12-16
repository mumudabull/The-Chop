// File: apps/web/src/components/trade/order-ticket/liquidation-block.tsx
// Purpose: LiquidationBlock (passdown 2.5): Imperial's projected liquidation price for this order, how far it is from
// the entry, and the collateral lost there, shown before submit on every breakpoint (passdown 2.11). The price is
// Imperial's own projection (GET /armada/liquidation-preview through chop-api); when Imperial cannot project one, the
// row says so instead of estimating. Also the plain line shown above 20x (spec v1 3.2 item 6).

import { CONNECT_COPY } from "@/lib/interface-copy";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import { formatLeverage, liquidationMoveDescription } from "@/lib/trading/order-ticket-math";
import { formatMovePercent, formatTicketPrice, formatUsd } from "@/lib/trading/ticket-format";
import type { TradePreview } from "@/lib/trading/trading-api";
import { ReviewRow, ReviewRowSkeleton } from "./review-row";

export interface LiquidationBlockProps {
  readonly status: "signed_out" | "loading" | "ready" | "unavailable";
  readonly liquidation: TradePreview["liquidation"] | null;
  readonly priceDecimals: number;
  readonly isChanged?: boolean;
  /** Compact form for the phone sheet footer: the price only. */
  readonly isCompact?: boolean;
}

export function LiquidationBlock({
  status,
  liquidation,
  priceDecimals,
  isChanged = false,
  isCompact = false,
}: LiquidationBlockProps) {
  const label = ORDER_TICKET_COPY.liquidationEstimate;
  if (status === "signed_out") {
    return (
      <ReviewRow label={label}>
        <span className="text-ink-muted">{CONNECT_COPY.connectToSeeExactFees}</span>
      </ReviewRow>
    );
  }
  if (liquidation === null) {
    return status === "loading" ? (
      <ReviewRowSkeleton label={label} />
    ) : (
      <ReviewRow label={label}>
        <span className="text-ink-muted">-</span>
      </ReviewRow>
    );
  }
  if (!liquidation.available || liquidation.price === null) {
    const reason =
      !liquidation.available && liquidation.reason === "preview_failed"
        ? ORDER_TICKET_COPY.liquidationPreviewFailed
        : ORDER_TICKET_COPY.liquidationNotProjectable;
    return (
      <ReviewRow label={label} isChanged={isChanged}>
        <span className="text-ink-muted">{reason}</span>
      </ReviewRow>
    );
  }
  const detailParts: string[] = [];
  if (liquidation.distancePercent !== null) {
    detailParts.push(
      ORDER_TICKET_COPY.liquidationDistance(formatMovePercent(liquidation.distancePercent)),
    );
  }
  detailParts.push(ORDER_TICKET_COPY.collateralAtRisk(formatUsd(liquidation.collateralAtRiskUsd)));
  return (
    <ReviewRow
      label={label}
      isChanged={isChanged}
      isEmphasized
      detail={isCompact ? undefined : detailParts.join(", ")}
    >
      {formatTicketPrice(liquidation.price, priceDecimals)}
    </ReviewRow>
  );
}

/** Above 20x: the move against the position that liquidates it, in plain words. */
export function HighLeverageLine({
  leverage,
  liquidation,
}: {
  readonly leverage: number;
  readonly liquidation: TradePreview["liquidation"] | null;
}) {
  if (leverage <= 20) {
    return null;
  }
  const projected = liquidation?.available === true ? liquidation.distancePercent : null;
  const move = liquidationMoveDescription(leverage, projected);
  const leverageText = formatLeverage(leverage);
  const percentText = formatMovePercent(move.percent);
  return (
    <p className="text-caption text-ink-muted">
      {move.isUpperBound
        ? ORDER_TICKET_COPY.liquidationMoveUpperBound(leverageText, percentText)
        : ORDER_TICKET_COPY.liquidationMoveExact(leverageText, percentText)}
    </p>
  );
}
