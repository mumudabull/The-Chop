// File: apps/web/src/components/trade/order-ticket/position-summary.tsx
// Purpose: the open position on this market, shown at the top of the ticket when the profile holds one: side, size,
// entry and Imperial's liquidation price, a picker when there is more than one (hedge mode), and Close position, which
// opens Review for a full market close (Review then Confirm makes the close two steps). Take profit and stop loss for
// the same position are on the TP and SL order types. The full positions table arrives with the portfolio (T7).

import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import { formatTicketPrice, formatUsd } from "@/lib/trading/ticket-format";
import type { TradePosition } from "@/lib/trading/trading-api";
import { ReviewRow } from "./review-row";

export interface PositionSummaryProps {
  readonly symbol: string;
  readonly positions: readonly TradePosition[];
  readonly selectedPosition: TradePosition;
  readonly priceDecimals: number;
  readonly disabled: boolean;
  readonly onSelectPosition: (positionId: string) => void;
  readonly onClose: (position: TradePosition) => void;
}

function sideLabel(side: TradePosition["side"]): string {
  return side === "short" ? ORDER_TICKET_COPY.sideShort : ORDER_TICKET_COPY.sideLong;
}

function priceOrDash(value: number | null, priceDecimals: number): string {
  return value === null ? "-" : formatTicketPrice(value, priceDecimals);
}

export function PositionSummary({
  symbol,
  positions,
  selectedPosition,
  priceDecimals,
  disabled,
  onSelectPosition,
  onClose,
}: PositionSummaryProps) {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-hairline bg-canvas p-3">
      <h3 className="text-body font-semibold text-ink">
        {ORDER_TICKET_COPY.positionHeading(symbol)}
      </h3>
      {positions.length > 1 ? (
        <Segmented
          label={ORDER_TICKET_COPY.positionPicker}
          isFullWidth
          disabled={disabled}
          value={selectedPosition.id}
          options={positions.map((position) => ({
            value: position.id,
            label: ORDER_TICKET_COPY.positionOption(
              sideLabel(position.side),
              position.sizeUsd === null ? "-" : formatUsd(position.sizeUsd),
            ),
          }))}
          onValueChange={onSelectPosition}
        />
      ) : null}
      <dl className="flex flex-col gap-1">
        <ReviewRow label={ORDER_TICKET_COPY.sideLabel}>
          {sideLabel(selectedPosition.side)}
        </ReviewRow>
        <ReviewRow label={ORDER_TICKET_COPY.positionSizeShort}>
          {selectedPosition.sizeUsd === null ? "-" : `${formatUsd(selectedPosition.sizeUsd)} USD`}
        </ReviewRow>
        <ReviewRow label={ORDER_TICKET_COPY.positionEntry}>
          {priceOrDash(selectedPosition.entryPrice, priceDecimals)}
        </ReviewRow>
        <ReviewRow label={ORDER_TICKET_COPY.positionLiquidation}>
          {priceOrDash(selectedPosition.liquidationPrice, priceDecimals)}
        </ReviewRow>
      </dl>
      <Button
        variant="secondary"
        disabled={disabled}
        onClick={() => {
          onClose(selectedPosition);
        }}
      >
        {ORDER_TICKET_COPY.closePosition}
      </Button>
    </section>
  );
}
