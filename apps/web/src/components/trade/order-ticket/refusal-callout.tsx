// File: apps/web/src/components/trade/order-ticket/refusal-callout.tsx
// Purpose: RefusalCallout (passdown 2.4 b and 2.8): Imperial's refusal under the heading "Imperial did not accept this
// order", with Imperial's message exactly as sent (byte for byte, never paraphrased or truncated, wrapping allowed),
// Imperial's error code when it sent one, and a Copy message button that copies the same exact text. It sits directly
// above the submit button and is announced as an alert. No added advice or blame.

import { Banner } from "@/components/ui/banner";
import { CopyButton } from "@/components/ui/copy-button";
import { TICKET_COPY } from "@/lib/interface-copy";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import type { OrderRefusal } from "@/lib/trading/trading-api";

export interface RefusalCalloutProps {
  readonly refusal: OrderRefusal;
  /** Heading override for refusals that are not Imperial's (chop-api refused before sending). */
  readonly title?: string;
}

export function RefusalCallout({
  refusal,
  title = TICKET_COPY.refusalHeading,
}: RefusalCalloutProps) {
  const message = refusal.message;
  return (
    <Banner
      tone="critical"
      title={title}
      isLiveAnnouncement
      actionPlacement="below"
      action={
        message !== null && message !== "" ? (
          <CopyButton
            value={message}
            label={ORDER_TICKET_COPY.copyMessage}
            variant="secondary"
            size="compact"
          />
        ) : undefined
      }
    >
      <span className="flex flex-col gap-1">
        {message !== null && message !== "" ? (
          <span className="break-words whitespace-pre-wrap text-ink" data-testid="refusal-message">
            {message}
          </span>
        ) : (
          <span>{ORDER_TICKET_COPY.refusalNoText}</span>
        )}
        {refusal.code !== null ? (
          <span className="text-caption text-ink-muted">
            {ORDER_TICKET_COPY.refusalCode(refusal.code)}
          </span>
        ) : null}
      </span>
    </Banner>
  );
}
