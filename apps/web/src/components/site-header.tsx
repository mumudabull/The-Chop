// File: apps/web/src/components/site-header.tsx
// Purpose: top bar with The Chop wordmark and the account control (Connect wallet or the account menu), shared by
// every page. U1 replaces this bar with the full TopNav, which takes the same AccountControl.

import Link from "next/link";
import { AccountControl } from "@/components/auth/account-control";

export function SiteHeader() {
  return (
    <header className="border-b bg-surface">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-3 md:px-6">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="text-heading">The Chop</span>
          <span className="text-caption text-ink-muted">by Snibbu</span>
        </Link>
        <AccountControl className="flex" />
      </div>
    </header>
  );
}
