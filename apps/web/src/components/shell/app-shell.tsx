// File: apps/web/src/components/shell/app-shell.tsx
// Purpose: the frame around every page (passdown 2.9 U1): skip link, sticky TopNav, the main landmark,
// SiteFooter, and the BottomTabBar under 1024px wide, all inside the one MarketDataStatusProvider that
// polls chop-api /health for the DataChip. Pages render only their own content. Visual styling lives in
// globals.css tokens and these shell components, so a brand restyle does not touch routes. Below 1024px
// the shell is the gold phone design (gold top bar, five-tab bar with the raised Trade button, and Snibbu's
// floating bubble on the Board, Portfolio and Rewards).

import type { ReactNode } from "react";
import { SHELL_COPY } from "@/lib/interface-copy";
import { BottomTabBar } from "./bottom-tab-bar";
import { FloatingMascot } from "./floating-mascot";
import { MarketDataStatusProvider } from "./market-data-status-provider";
import { SiteFooter } from "./site-footer";
import { TopNav } from "./top-nav";

/** id of the main landmark; the skip link targets it. */
export const MAIN_CONTENT_ID = "main-content";

export interface AppShellProps {
  readonly children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  return (
    <MarketDataStatusProvider>
      {/* Visually hidden until focused, so keyboard users can jump past the navigation. */}
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only z-50 rounded-input bg-surface px-3 py-2 text-body text-accent focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:border focus:border-ink-muted"
      >
        {SHELL_COPY.skipToContent}
      </a>
      {/* Under 1024px the fixed tab bar (4.25rem plus the safe-area inset) would cover the end of the page,
          so the frame is padded by the same amount, plus 1rem for the raised Trade button. */}
      <div className="flex min-h-dvh flex-col pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-0">
        <TopNav />
        <main id={MAIN_CONTENT_ID} tabIndex={-1} className="flex-1 focus:outline-none">
          {children}
        </main>
        <SiteFooter />
        <FloatingMascot />
      </div>
      <BottomTabBar />
    </MarketDataStatusProvider>
  );
}
