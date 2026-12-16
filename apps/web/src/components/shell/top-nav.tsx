"use client";

// File: apps/web/src/components/shell/top-nav.tsx
// Purpose: sticky top bar for every page (passdown 2.2). From 1024px wide it is the gold desktop bar (gold
// desktop pass of 2026-12-15, modelled on imperial.trade's header: brand at the left, the destinations as a
// row of links, account and status at the right): Snibbu's avatar and wordmark, the five live destinations
// (Board, Trade, Portfolio, Rewards, Transparency), Earn greyed out as coming soon, then the points pill
// (signed in only), the DataChip, the selected profile's balance with Deposit and Withdraw (T5, signed
// in only) and the account control. The current destination carries
// aria-current="page" and a pale gold pill. Below 1024px the header holds the gold PhoneTopBar instead, and
// the destinations move to the BottomTabBar and the menu sheet.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { joinClassNames } from "@/lib/class-names";
import { SHELL_COPY } from "@/lib/interface-copy";
import {
  COMING_SOON_DESTINATIONS,
  isDestinationActive,
  PRIMARY_NAVIGATION,
} from "@/lib/navigation";
import { SnibbuAvatar } from "@/components/art/snibbu-art";
import { AccountControl } from "@/components/auth/account-control";
import { AccountMenuFundsActions } from "@/components/funds/account-menu-funds-actions";
import { HeaderFunds } from "@/components/funds/header-funds";
import { ComingSoonNavItem } from "./coming-soon-nav-item";
import { DataChip } from "./data-chip";
import { PhoneTopBar } from "./phone-top-bar";
import { PointsPill } from "./points-pill";

export function TopNav() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30">
      <PhoneTopBar className="lg:hidden" />
      {/* Flat gold with a darker gold rule under it; ink text on gold-400 is 9.0:1, the soft ink 6.29:1. */}
      <div className="hidden h-16 items-center gap-6 border-b border-gold-600 bg-gold-400 px-6 lg:flex">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 rounded-full text-gold-ink focus-visible:outline-gold-ink"
        >
          {/* White tile behind the avatar so Snibbu's sand shell does not melt into the gold. */}
          <span className="flex size-10 items-center justify-center rounded-[0.75rem] bg-white">
            <SnibbuAvatar size={32} isDecorative />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-heading font-bold">{SHELL_COPY.wordmark}</span>
            <span className="text-caption text-gold-ink-soft">{SHELL_COPY.wordmarkByline}</span>
          </span>
        </Link>

        <nav aria-label={SHELL_COPY.primaryNavigationLabel}>
          <ul className="flex items-center gap-1">
            {PRIMARY_NAVIGATION.map((destination) => {
              const isActive = isDestinationActive(destination, pathname);
              return (
                <li key={destination.href} className="flex">
                  <Link
                    href={destination.href}
                    aria-current={isActive ? "page" : undefined}
                    className={joinClassNames(
                      "flex h-9 items-center rounded-full px-3 text-body font-medium transition-colors duration-150 focus-visible:outline-gold-ink",
                      isActive
                        ? "bg-gold-50 text-gold-ink"
                        : "text-gold-ink-soft hover:bg-gold-300 hover:text-gold-ink",
                    )}
                  >
                    {destination.label}
                  </Link>
                </li>
              );
            })}
            {COMING_SOON_DESTINATIONS.map((destination) => (
              <li key={destination.label} className="flex">
                <ComingSoonNavItem destination={destination} placement="bar" />
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {/* The pill needs about 260px; below 1440px the signed-in bar would overflow, so it shows from 2xl
              only and Rewards in the row stays the way to the points. */}
          <PointsPill className="hidden 2xl:inline-flex" />
          <DataChip variant="bar" />
          <HeaderFunds placement="top-bar" className="hidden xl:flex" />
          <AccountControl
            placement="top-bar"
            className="flex shrink-0 whitespace-nowrap"
            connectButtonVariant="contrast"
            menuActions={(closeMenu) => <AccountMenuFundsActions closeMenu={closeMenu} />}
          />
        </div>
      </div>
    </header>
  );
}
