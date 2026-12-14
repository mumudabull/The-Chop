"use client";

// File: apps/web/src/components/shell/top-nav.tsx
// Purpose: sticky top bar for every page (passdown 2.2). From 1024px wide: wordmark, the five primary
// destinations (Board, Trade, Portfolio, Rewards, Transparency), the DataChip and the account slot. Below
// 1024px: wordmark, DataChip and a menu button; the destinations move to the BottomTabBar and the menu
// sheet. The current destination carries aria-current="page" and an accent underline.

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { joinClassNames } from "@/lib/class-names";
import { SHELL_COPY } from "@/lib/interface-copy";
import { isDestinationActive, PRIMARY_NAVIGATION } from "@/lib/navigation";
import { CHOP_ART } from "@/components/chop-grade/art";
import { AccountControl } from "@/components/auth/account-control";
import { DataChip } from "./data-chip";
import { PhoneMenu } from "./phone-menu";

export function TopNav() {
  const pathname = usePathname();
  return (
    // A 1px hairline under the sticky header is the only depth cue allowed (passdown 2.3).
    <header className="sticky top-0 z-30 border-b bg-surface">
      <div className="flex h-14 items-center gap-6 px-4 lg:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 rounded-chip">
          <Image
            src={CHOP_ART.mascot.src}
            alt=""
            width={28}
            height={28}
            className="size-7 rounded-card object-cover"
          />
          <span className="text-heading">{SHELL_COPY.wordmark}</span>
          <span className="hidden text-caption text-ink-muted md:inline">
            {SHELL_COPY.wordmarkByline}
          </span>
        </Link>

        <nav aria-label={SHELL_COPY.primaryNavigationLabel} className="hidden h-full lg:block">
          <ul className="flex h-full items-stretch gap-1">
            {PRIMARY_NAVIGATION.map((destination) => {
              const isActive = isDestinationActive(destination, pathname);
              return (
                <li key={destination.href} className="flex">
                  <Link
                    href={destination.href}
                    aria-current={isActive ? "page" : undefined}
                    className={joinClassNames(
                      // The 2px bottom border is the active marker; inactive links keep a transparent one
                      // so text does not shift when the active page changes.
                      "flex items-center border-b-2 px-3 text-body transition-colors duration-150",
                      isActive
                        ? "border-accent font-medium text-ink"
                        : "border-transparent text-ink-muted hover:text-ink",
                    )}
                  >
                    {destination.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <DataChip variant="bar" />
          <AccountControl placement="top-bar" className="hidden lg:flex" />
          <PhoneMenu className="lg:hidden" />
        </div>
      </div>
    </header>
  );
}
