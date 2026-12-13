// File: apps/web/src/components/trade/order-ticket/fee-block.tsx
// Purpose: FeeBlock (passdown 2.5): Imperial's fee and The Chop's builder fee on separate lines, each with its rate in
// bps and its USD amount for this fill, then the total and the price move that covers opening and closing fees. Every
// number comes from chop-api's preview, which prices Imperial's fee from the live quote and The Chop's only when
// Imperial has confirmed the builder code at the configured rate. Signed out, it says "Connect to see exact fees" and
// shows no numbers. When the builder fee is not active, the line says it is not charged and why.

import { Info } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { CONNECT_COPY } from "@/lib/interface-copy";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import { formatBps, formatMovePercent, formatUsd } from "@/lib/trading/ticket-format";
import type { BuilderFeeView, TradePreview } from "@/lib/trading/trading-api";
import { ReviewRow, ReviewRowSkeleton } from "./review-row";

export type FeeBlockStatus = "signed_out" | "loading" | "ready" | "unavailable";

export interface FeeBlockProps {
  readonly status: FeeBlockStatus;
  readonly fees: TradePreview["fees"] | null;
  /** The builder fee status from chop-api's config, used when no preview is on screen. */
  readonly builderFee: BuilderFeeView | null;
  /** Compact form for the phone sheet's sticky footer: the two fees only, both still named. */
  readonly isCompact?: boolean;
}

function BuilderFeeLabel({ rateText }: { readonly rateText: string | null }) {
  return (
    <span className="inline-flex items-center gap-1">
      {ORDER_TICKET_COPY.builderFee}
      {rateText !== null ? <span className="text-caption">{rateText}</span> : null}
      <Tooltip content={ORDER_TICKET_COPY.builderFeeTooltip} align="center">
        {(triggerProps) => (
          <button
            type="button"
            aria-label={ORDER_TICKET_COPY.builderFeeInfoLabel}
            className="inline-flex size-5 items-center justify-center rounded-full text-ink-muted"
            {...triggerProps}
          >
            <Info aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
          </button>
        )}
      </Tooltip>
    </span>
  );
}

export function FeeBlock({ status, fees, builderFee, isCompact = false }: FeeBlockProps) {
  const builderView = fees?.builderFee ?? builderFee;
  const inactiveNote =
    builderView?.status === "inactive"
      ? ORDER_TICKET_COPY.builderFeeInactiveNote(builderView.reason)
      : null;

  if (status === "signed_out") {
    return (
      <>
        <ReviewRow label={ORDER_TICKET_COPY.imperialFee}>
          <span className="text-ink-muted">{CONNECT_COPY.connectToSeeExactFees}</span>
        </ReviewRow>
        <ReviewRow label={<BuilderFeeLabel rateText={null} />}>
          <span className="text-ink-muted">{CONNECT_COPY.connectToSeeExactFees}</span>
        </ReviewRow>
      </>
    );
  }

  if (fees === null) {
    if (status === "loading") {
      return (
        <>
          <ReviewRowSkeleton label={ORDER_TICKET_COPY.imperialFee} />
          <ReviewRowSkeleton label={ORDER_TICKET_COPY.builderFee} />
          {isCompact ? null : <ReviewRowSkeleton label={ORDER_TICKET_COPY.totalFees} />}
        </>
      );
    }
    // No preview (incomplete draft or a failed quote): name both fees, show no invented numbers.
    return (
      <>
        <ReviewRow label={ORDER_TICKET_COPY.imperialFee}>
          <span className="text-ink-muted">-</span>
        </ReviewRow>
        <ReviewRow
          label={
            <BuilderFeeLabel
              rateText={
                builderView?.status === "active"
                  ? ORDER_TICKET_COPY.feeRate(formatBps(builderView.feeBps))
                  : null
              }
            />
          }
          detail={isCompact ? undefined : (inactiveNote ?? undefined)}
        >
          <span className="text-ink-muted">
            {builderView?.status === "inactive" ? ORDER_TICKET_COPY.builderFeeInactive : "-"}
          </span>
        </ReviewRow>
      </>
    );
  }

  return (
    <>
      <ReviewRow
        label={
          <span className="inline-flex items-center gap-1">
            {ORDER_TICKET_COPY.imperialFee}
            <span className="text-caption">
              {ORDER_TICKET_COPY.feeRate(formatBps(fees.imperialFeeBps))}
            </span>
          </span>
        }
      >
        ${formatUsd(fees.imperialFeeUsd)}
      </ReviewRow>
      <ReviewRow
        label={
          <BuilderFeeLabel
            rateText={
              fees.builderFeeBps === null
                ? null
                : ORDER_TICKET_COPY.feeRate(formatBps(fees.builderFeeBps))
            }
          />
        }
        detail={isCompact ? undefined : (inactiveNote ?? undefined)}
      >
        {fees.builderFeeUsd === null ? (
          <span className="text-ink-muted">{ORDER_TICKET_COPY.builderFeeInactive}</span>
        ) : (
          `$${formatUsd(fees.builderFeeUsd)}`
        )}
      </ReviewRow>
      {isCompact ? null : (
        <>
          <ReviewRow label={ORDER_TICKET_COPY.totalFees} isEmphasized>
            ${formatUsd(fees.totalFeeUsd)}
          </ReviewRow>
          <ReviewRow label={ORDER_TICKET_COPY.breakEven} detail={ORDER_TICKET_COPY.breakEvenHelp}>
            {formatMovePercent(fees.breakEvenMovePercent)}
          </ReviewRow>
        </>
      )}
    </>
  );
}
