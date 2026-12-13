// File: apps/web/src/components/site-footer.tsx
// Purpose: footer carrying the plain execution statement and the leverage risk line on every page.

import { ExecutionLine, RiskLine } from "@/components/ui/compliance-lines";

export function SiteFooter() {
  return (
    <footer className="border-t bg-surface">
      <div className="mx-auto flex max-w-5xl flex-col gap-1 px-6 py-6 md:flex-row md:justify-between">
        <ExecutionLine />
        <RiskLine />
      </div>
    </footer>
  );
}
