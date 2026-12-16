"use client";

// File: apps/web/src/components/shell/bottom-tab-bar.tsx
// Purpose: the gold phone tab bar below 1024px (design brief section 2, BottomNav): a 68px gold bar plus the
// device's safe-area inset, five equal columns (Board, Markets, Trade, Portfolio, Rewards), each a lucide
// icon over a visible label. The current tab carries aria-current="page", a white 40x4 marker on the top
// edge and heavier ink text, so its state never depends on colour alone. Trade is the raised centre
// button: a 70px brown circle with a white ring and a gold icon, lifted 26px above the bar, outlined in
// ink when current. Brown, not green, so the main tab never reads as a buy call.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { joinClassNames } from "@/lib/class-names";
import { SHELL_COPY } from "@/lib/interface-copy";
import {
  isDestinationActive,
  PHONE_TAB_DESTINATIONS,
  type NavigationDestination,
} from "@/lib/navigation";

interface TabLinkProps {
  readonly destination: NavigationDestination;
  readonly isActive: boolean;
}

function StandardTabLink({ destination, isActive }: TabLinkProps) {
  const DestinationIcon = destination.icon;
  return (
    <Link
      href={destination.href}
      aria-current={isActive ? "page" : undefined}
      className={joinClassNames(
        "relative flex flex-1 flex-col items-center justify-center gap-0.5 text-phone-meta",
        isActive ? "font-black text-gold-ink" : "font-extrabold text-gold-ink-soft",
      )}
    >
      {isActive ? (
        <span
          aria-hidden="true"
          className="absolute top-0 left-1/2 h-1 w-10 -translate-x-1/2 rounded-b-full bg-white"
        />
      ) : null}
      <DestinationIcon aria-hidden="true" className="size-6" strokeWidth={isActive ? 2.6 : 2.2} />
      <span>{destination.label}</span>
    </Link>
  );
}

function CenterTabLink({ destination, isActive }: TabLinkProps) {
  const DestinationIcon = destination.icon;
  return (
    <Link
      href={destination.href}
      aria-current={isActive ? "page" : undefined}
      className={joinClassNames(
        "relative flex flex-1 flex-col items-center justify-end pb-2 text-phone-meta",
        isActive ? "font-black text-gold-ink" : "font-extrabold text-gold-ink-soft",
      )}
    >
      <span
        aria-hidden="true"
        className={joinClassNames(
          "phone-trade-button absolute -top-[1.625rem] left-1/2 flex size-[4.375rem] -translate-x-1/2 items-center justify-center rounded-full border-4 border-white shadow-phone-card",
          isActive ? "outline-[3px] outline-gold-ink outline-solid" : null,
        )}
      >
        <DestinationIcon className="size-[1.875rem]" strokeWidth={2.2} />
      </span>
      <span>{destination.label}</span>
    </Link>
  );
}

export function BottomTabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label={SHELL_COPY.phoneTabsLabel}
      className="phone-gold-bar fixed inset-x-0 bottom-0 z-30 border-t-2 border-gold-600 pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {/* 68px (4.25rem) tall. AppShell pads the page by 4.25rem plus the inset below 1024px to match. */}
      <ul className="mx-auto grid h-[4.25rem] max-w-[35rem] grid-cols-5">
        {PHONE_TAB_DESTINATIONS.map((destination) => {
          const isActive = isDestinationActive(destination, pathname);
          return (
            <li key={destination.href} className="flex">
              {destination.isPhoneCenterTab === true ? (
                <CenterTabLink destination={destination} isActive={isActive} />
              ) : (
                <StandardTabLink destination={destination} isActive={isActive} />
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
