// File: apps/web/src/components/trade/order-ticket/quote-timer.tsx
// Purpose: QuoteTimer (passdown 2.5): the quote countdown from Imperial's 20 s quoteId lifetime ("This quote is an
// estimate. It expires in 0:17."), then "Quote expired, refreshing" while a replacement loads, the rate-limited
// wait ("Quotes are slowed. Try again in Ns."), and a quote failure with Retry. Secondary text that never pulses or
// changes colour (spec v1 3.2). The countdown uses this browser's monotonic clock, so wall-clock skew cannot affect it.

import { Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RATE_LIMIT_COPY, TICKET_COPY } from "@/lib/interface-copy";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import type { QuoteSnapshot } from "@/lib/trading/quote-refresher";

export interface QuoteTimerProps {
  readonly quote: QuoteSnapshot;
  /** performance.now(), ticking once a second; 0 before the first tick. */
  readonly monotonicNow: number;
  readonly onRetry: () => void;
}

export function QuoteTimer({ quote, monotonicNow, onRetry }: QuoteTimerProps) {
  if (quote.status === "idle" || quote.status === "signed_out") {
    return null;
  }
  if (quote.status === "rate_limited") {
    const secondsLeft =
      quote.retryAtMonotonic === null || monotonicNow === 0
        ? (quote.failure?.retryAfterSeconds ?? 0)
        : (quote.retryAtMonotonic - monotonicNow) / 1000;
    return (
      <p className="flex items-center gap-1.5 text-caption text-ink" role="status">
        <Timer aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
        {RATE_LIMIT_COPY.quotesSlowed(secondsLeft)}
      </p>
    );
  }
  if (quote.status === "failed") {
    return (
      <div className="flex flex-col gap-1" role="status">
        <p className="flex items-center gap-1.5 text-caption text-ink">
          <Timer aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
          {ORDER_TICKET_COPY.quoteUnavailable}
        </p>
        {quote.failure !== null ? (
          <p className="text-caption text-ink">{quote.failure.message}</p>
        ) : null}
        <Button variant="ghost" size="compact" className="self-start" onClick={onRetry}>
          {ORDER_TICKET_COPY.quoteRetry}
        </Button>
      </div>
    );
  }
  const { current } = quote;
  let text: string = ORDER_TICKET_COPY.quoteUpdating;
  if (current !== null) {
    const now = monotonicNow === 0 ? current.receivedAtMonotonic : monotonicNow;
    const secondsRemaining = (current.expiresAtMonotonic - now) / 1000;
    if (secondsRemaining > 0) {
      text = TICKET_COPY.quoteExpiresIn(secondsRemaining);
    } else {
      text =
        quote.status === "loading"
          ? ORDER_TICKET_COPY.quoteRefreshingAfterExpiry
          : TICKET_COPY.quoteExpired;
    }
  }
  return (
    <p className="flex items-center gap-1.5 text-caption text-ink-muted">
      <Timer aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
      <span>{text}</span>
    </p>
  );
}
