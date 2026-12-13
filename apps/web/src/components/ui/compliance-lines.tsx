// File: apps/web/src/components/ui/compliance-lines.tsx
// Purpose: DisclaimerLine, RiskLine and ExecutionLine. Each renders its constant from lib/compliance-copy
// so the wording is never retyped (passdown 2.1). DisclaimerLine goes on every chart and regime card,
// RiskLine on trade screens, ExecutionLine in the footer. No Imperial logo until approved.

import { Info, TriangleAlert } from "lucide-react";
import { joinClassNames } from "@/lib/class-names";
import {
  CHOP_INDEX_DISCLAIMER,
  EXECUTION_NOTICE,
  LEVERAGE_RISK_NOTICE,
} from "@/lib/compliance-copy";

interface ComplianceLineProps {
  readonly className?: string;
}

/** "The CHOP Index describes how a market has moved. It is not a trade signal." */
export function DisclaimerLine({ className }: ComplianceLineProps) {
  return (
    <p className={joinClassNames("flex items-start gap-2 text-caption text-ink-muted", className)}>
      <Info aria-hidden="true" className="mt-px size-3.5 shrink-0" strokeWidth={1.75} />
      <span>{CHOP_INDEX_DISCLAIMER}</span>
    </p>
  );
}

/** "Leveraged perpetuals carry a high risk of loss." */
export function RiskLine({ className }: ComplianceLineProps) {
  return (
    <p className={joinClassNames("flex items-start gap-2 text-caption text-ink-muted", className)}>
      <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" strokeWidth={1.75} />
      <span>{LEVERAGE_RISK_NOTICE}</span>
    </p>
  );
}

/** "Orders placed through The Chop execute on Imperial." Plain text only. */
export function ExecutionLine({ className }: ComplianceLineProps) {
  return (
    <p className={joinClassNames("text-caption text-ink-muted", className)}>{EXECUTION_NOTICE}</p>
  );
}
