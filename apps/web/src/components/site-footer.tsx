// File: apps/web/src/components/site-footer.tsx
// Purpose: footer carrying the plain execution statement and the leverage risk line on every page.

import { EXECUTION_NOTICE, LEVERAGE_RISK_NOTICE } from "@/lib/compliance-copy";

export function SiteFooter() {
  return (
    <footer className="border-t bg-surface">
      <div className="mx-auto flex max-w-5xl flex-col gap-1 px-6 py-6 text-xs text-ink-muted sm:flex-row sm:justify-between">
        <p>{EXECUTION_NOTICE}</p>
        <p>{LEVERAGE_RISK_NOTICE}</p>
      </div>
    </footer>
  );
}
