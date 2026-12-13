"use client";

// File: apps/web/src/components/shell/bottom-tab-bar.tsx
// Purpose: fixed bottom tab bar for layouts under 1024px wide (passdown 2.2 and 2.7): Board, Trade, Portfolio
// and Rewards, each a 56px-tall target with a lucide icon and a visible label. Sits above the device's home
// indicator using the safe-area inset. The current tab carries aria-current="page" and accent text; the
// label is always present, so the state never depends on colour alone.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { joinClassNames } from "@/lib/class-names";
import { SHELL_COPY } from "@/lib/interface-copy";
import { isDestinationActive, PHONE_TAB_DESTINATIONS } from "@/lib/navigation";

export function BottomTabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label={SHELL_COPY.phoneTabsLabel}
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {/* 56px (h-14) tall. AppShell pads the page by 3.5rem plus the inset below 1024px to match. */}
      <ul className="mx-auto grid h-14 max-w-xl grid-cols-4">
        {PHONE_TAB_DESTINATIONS.map((destination) => {
          const isActive = isDestinationActive(destination, pathname);
          const DestinationIcon = destination.icon;
          return (
            <li key={destination.href} className="flex">
              <Link
                href={destination.href}
                aria-current={isActive ? "page" : undefined}
                className={joinClassNames(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 text-caption transition-colors duration-150",
                  isActive ? "font-medium text-accent" : "text-ink-muted hover:text-ink",
                )}
              >
                <DestinationIcon aria-hidden="true" className="size-5" strokeWidth={1.75} />
                <span>{destination.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
