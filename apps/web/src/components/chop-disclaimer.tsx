// File: apps/web/src/components/chop-disclaimer.tsx
// Purpose: the mandatory "not a trade signal" line shown with every chart and regime card.

import { Info } from "lucide-react";
import { CHOP_INDEX_DISCLAIMER } from "@/lib/compliance-copy";

export function ChopDisclaimer() {
  return (
    <p className="flex items-start gap-2 text-sm text-ink-muted">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
      <span>{CHOP_INDEX_DISCLAIMER}</span>
    </p>
  );
}
