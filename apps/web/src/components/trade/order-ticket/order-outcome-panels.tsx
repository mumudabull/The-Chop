// File: apps/web/src/components/trade/order-ticket/order-outcome-panels.tsx
// Purpose: the ticket's Result and Checking views (passdown 2.4 b, steps 3 and 4). Result: accepted (market orders
// with Imperial's fill rule, resting limit and trigger orders, closes with Imperial's reported fill, duplicates),
// refused (Imperial's text verbatim in the RefusalCallout), or not sent (chop-api's reason; nothing was placed).
// Checking: shown after a submit whose outcome is unknown; it reads Imperial's live orders, recent history and
// positions, lists what it finds, and only then lets the trader go back. It never re-sends the order.

import Link from "next/link";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { TICKET_COPY } from "@/lib/interface-copy";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import type { TicketPhase } from "@/lib/trading/order-ticket-state";
import { formatBps, formatTicketPrice, formatUsd } from "@/lib/trading/ticket-format";
import { RefusalCallout } from "./refusal-callout";

export interface OrderResultPanelProps {
  readonly phase: Extract<TicketPhase, { name: "result" }>;
  readonly priceDecimals: number;
  readonly onDismiss: () => void;
}

function decimalTextAsNumber(text: string): number | null {
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function OrderResultPanel({ phase, priceDecimals, onDismiss }: OrderResultPanelProps) {
  const { outcome } = phase;

  if (outcome.kind === "refused") {
    return (
      <div className="flex flex-col gap-3">
        <RefusalCallout refusal={outcome.refusal} />
        <Button variant="secondary" onClick={onDismiss}>
          {ORDER_TICKET_COPY.backToTicket}
        </Button>
      </div>
    );
  }

  if (outcome.kind === "not_sent") {
    return (
      <div className="flex flex-col gap-3">
        <Banner tone="notice" title={ORDER_TICKET_COPY.resultNotSentTitle} isLiveAnnouncement>
          {outcome.failure.message}
        </Banner>
        <Button variant="secondary" onClick={onDismiss}>
          {ORDER_TICKET_COPY.backToTicket}
        </Button>
      </div>
    );
  }

  const { result } = outcome;
  let title: string = ORDER_TICKET_COPY.resultAcceptedTitle;
  let body: string | null = null;
  if (result.duplicate) {
    title = ORDER_TICKET_COPY.resultDuplicateTitle;
    body = ORDER_TICKET_COPY.resultDuplicateBody;
  } else if (result.kind === "close_market") {
    const fill = result.closeFill;
    if (fill !== null) {
      title = fill.fullyClosed
        ? ORDER_TICKET_COPY.resultClosedTitle
        : ORDER_TICKET_COPY.resultPartiallyClosedTitle;
      const size = decimalTextAsNumber(fill.sizeClosedUsd);
      const price = decimalTextAsNumber(fill.exitPrice);
      body =
        size !== null && price !== null
          ? ORDER_TICKET_COPY.resultCloseFill(
              formatUsd(size),
              formatTicketPrice(price, priceDecimals),
            )
          : null;
    } else {
      body = TICKET_COPY.fillRule;
    }
  } else if (result.resting) {
    title = ORDER_TICKET_COPY.resultRestingTitle;
    body = ORDER_TICKET_COPY.resultRestingBody;
  } else {
    body = TICKET_COPY.fillRule;
  }

  return (
    <div className="flex flex-col gap-3" role="status">
      <div className="flex flex-col gap-1 rounded-card border border-hairline border-l-[3px] border-l-accent bg-surface px-4 py-3">
        <p className="text-body font-semibold text-ink">{title}</p>
        {body !== null ? <p className="text-body text-ink-muted">{body}</p> : null}
        {result.builderFeeBps !== null ? (
          <p className="text-caption text-ink-muted">
            {ORDER_TICKET_COPY.resultBuilderFee(formatBps(result.builderFeeBps))}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 md:flex-row">
        <Link
          href="/portfolio"
          className="inline-flex h-11 flex-1 items-center justify-center rounded-input border border-ink-muted px-4 text-body font-medium text-ink hover:bg-canvas md:h-9"
        >
          {ORDER_TICKET_COPY.viewPositions}
        </Link>
        <Button className="flex-1" onClick={onDismiss}>
          {ORDER_TICKET_COPY.newOrder}
        </Button>
      </div>
    </div>
  );
}

export interface OrderCheckPanelProps {
  readonly phase: Extract<TicketPhase, { name: "checking" }>;
  readonly onCheckAgain: () => void;
  readonly onDismiss: () => void;
}

export function OrderCheckPanel({ phase, onCheckAgain, onDismiss }: OrderCheckPanelProps) {
  const { check } = phase;
  return (
    <div className="flex flex-col gap-3">
      <Banner tone="notice" title={ORDER_TICKET_COPY.checkingTitle} isLiveAnnouncement>
        <span className="flex flex-col gap-1">
          <span>{ORDER_TICKET_COPY.checkingBody(phase.reason)}</span>
          {phase.imperialMessage !== null && phase.imperialMessage !== "" ? (
            <span>
              {ORDER_TICKET_COPY.imperialSaid}{" "}
              <span className="break-words whitespace-pre-wrap text-ink">
                {phase.imperialMessage}
              </span>
            </span>
          ) : null}
        </span>
      </Banner>

      {check.status === "loading" ? (
        <p className="text-body text-ink-muted" role="status">
          {TICKET_COPY.checkingOrderStatus}
        </p>
      ) : null}

      {check.status === "failed" ? (
        <p className="text-body text-ink" role="status">
          {check.message}
        </p>
      ) : null}

      {check.status === "done" ? (
        <div className="flex flex-col gap-2" role="status">
          <p className="text-body font-medium text-ink">
            {check.findings.foundActivity
              ? ORDER_TICKET_COPY.checkFoundTitle
              : ORDER_TICKET_COPY.checkNothingTitle}
          </p>
          <p className="text-caption text-ink-muted">
            {check.findings.foundActivity
              ? ORDER_TICKET_COPY.checkFoundBody
              : ORDER_TICKET_COPY.checkNothingBody}
          </p>
          {check.findings.foundActivity ? (
            <ul className="flex flex-col gap-1 text-body">
              {check.findings.orders.map((order) => (
                <li key={order.orderPda} className="flex justify-between gap-2">
                  <span>
                    {order.side} {order.orderType}
                  </span>
                  <span className="tabular-nums text-ink-muted">
                    {ORDER_TICKET_COPY.checkOrderRow(
                      order.status,
                      order.sizeUsd === null ? "-" : formatUsd(order.sizeUsd),
                    )}
                  </span>
                </li>
              ))}
              {check.findings.changedPositions.map((position) => (
                <li key={position.id} className="text-ink">
                  {ORDER_TICKET_COPY.checkPositionRow(
                    position.side,
                    position.sizeUsd === null ? "-" : formatUsd(position.sizeUsd),
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-2 md:flex-row">
        <Button
          variant="secondary"
          className="flex-1"
          isLoading={check.status === "loading"}
          loadingLabel={TICKET_COPY.checkingOrderStatus}
          onClick={onCheckAgain}
        >
          {ORDER_TICKET_COPY.checkAgain}
        </Button>
        {check.status === "done" ? (
          <Button variant="ghost" className="flex-1" onClick={onDismiss}>
            {ORDER_TICKET_COPY.backToTicket}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
