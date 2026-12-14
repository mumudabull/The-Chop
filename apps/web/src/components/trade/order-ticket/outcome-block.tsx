// File: apps/web/src/components/trade/order-ticket/outcome-block.tsx
// Purpose: OutcomeBlock, the degen ticket's two prices for the order being built, shown while the trader edits it.
// "Doubles" is the price at which unrealised profit equals the collateral, before fees and funding, computed from
// the quote's estimated entry (or the mark until a quote arrives). "Liquidation" is Imperial's own projection from
// the trade preview and is never estimated here: without a projection the row says why. Each row gives the price,
// the signed move from entry and the USDC at stake, in words as well as colour.

import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import { doublingMovePercent, doublingPrice } from "@/lib/trading/order-ticket-math";
import type { TicketSide } from "@/lib/trading/order-ticket-state";
import { formatSignedMovePercent, formatTicketPrice, formatUsd } from "@/lib/trading/ticket-format";
import type { TradePreview } from "@/lib/trading/trading-api";

export interface OutcomeBlockProps {
  readonly status: "signed_out" | "loading" | "ready" | "unavailable";
  readonly side: TicketSide;
  readonly leverage: number;
  /** The collateral typed so far, or null while it is empty or not a number. */
  readonly collateralUsd: number | null;
  /** The quote's estimated entry when there is one, else the mark; null when neither is known. */
  readonly referenceEntryPrice: number | null;
  readonly liquidation: TradePreview["liquidation"] | null;
  readonly priceDecimals: number;
}

const PRICE_PLACEHOLDER = "-";

export function OutcomeBlock({
  status,
  side,
  leverage,
  collateralUsd,
  referenceEntryPrice,
  liquidation,
  priceDecimals,
}: OutcomeBlockProps) {
  const isLong = side === "long";
  const doublesAt = doublingPrice(referenceEntryPrice, leverage, side);
  // A favourable move is up for a long and down for a short; liquidation is the opposite direction.
  const favourableMovePercent = doublingMovePercent(leverage) * (isLong ? 1 : -1);
  const doublesDetail = (() => {
    if (collateralUsd === null) {
      return ORDER_TICKET_COPY.outcomeNeedsQuote;
    }
    if (doublesAt === 0) {
      return ORDER_TICKET_COPY.doublesAtZero;
    }
    return ORDER_TICKET_COPY.doublesDetail(
      formatSignedMovePercent(favourableMovePercent),
      formatUsd(collateralUsd),
    );
  })();

  const projectedLiquidation =
    liquidation?.available === true && liquidation.price !== null ? liquidation : null;
  const liquidationPrice = projectedLiquidation?.price ?? null;
  const liquidationDetail = (() => {
    if (status === "signed_out") {
      return ORDER_TICKET_COPY.outcomeNeedsWallet;
    }
    if (projectedLiquidation !== null) {
      const amountText = formatUsd(projectedLiquidation.collateralAtRiskUsd);
      return projectedLiquidation.distancePercent === null
        ? ORDER_TICKET_COPY.collateralAtRisk(amountText)
        : ORDER_TICKET_COPY.liquidationDetail(
            formatSignedMovePercent(
              Math.abs(projectedLiquidation.distancePercent) * (isLong ? -1 : 1),
            ),
            amountText,
          );
    }
    if (liquidation !== null && !liquidation.available) {
      return liquidation.reason === "preview_failed"
        ? ORDER_TICKET_COPY.liquidationPreviewFailed
        : ORDER_TICKET_COPY.liquidationNotProjectable;
    }
    if (liquidation !== null) {
      return ORDER_TICKET_COPY.liquidationNotProjectable;
    }
    return ORDER_TICKET_COPY.outcomeNeedsQuote;
  })();

  return (
    <section
      aria-label={ORDER_TICKET_COPY.outcomeHeading}
      className="overflow-hidden rounded-card border border-hairline"
    >
      <div>
        <div className="flex items-center justify-between gap-3 border-b border-dashed border-hairline p-3">
          <div className="flex min-w-0 flex-col">
            <p className="text-body font-semibold text-gain">{ORDER_TICKET_COPY.doublesLabel}</p>
            <p className="text-caption text-ink-muted">{doublesDetail}</p>
          </div>
          <p className="shrink-0 text-heading text-gain tabular-nums">
            {doublesAt === null || collateralUsd === null
              ? PRICE_PLACEHOLDER
              : formatTicketPrice(doublesAt, priceDecimals)}
          </p>
        </div>
        <div className="flex items-center justify-between gap-3 bg-loss/5 p-3">
          <div className="flex min-w-0 flex-col">
            <p className="text-body font-semibold text-loss">
              {ORDER_TICKET_COPY.liquidationLabel}
            </p>
            <p className="text-caption text-ink-muted">{liquidationDetail}</p>
          </div>
          <p className="shrink-0 text-heading text-loss tabular-nums">
            {liquidationPrice === null
              ? PRICE_PLACEHOLDER
              : formatTicketPrice(liquidationPrice, priceDecimals)}
          </p>
        </div>
      </div>
    </section>
  );
}
