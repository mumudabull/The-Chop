// File: apps/web/src/components/site-header.tsx
// Purpose: top bar with The Chop wordmark, shared by every page.

import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="border-b bg-surface">
      <div className="mx-auto flex h-14 max-w-5xl items-center px-6">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="text-base font-semibold tracking-tight">The Chop</span>
          <span className="text-xs text-ink-muted">by Snibbu</span>
        </Link>
      </div>
    </header>
  );
}
