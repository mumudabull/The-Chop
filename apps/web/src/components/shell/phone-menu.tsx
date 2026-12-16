"use client";

// File: apps/web/src/components/shell/phone-menu.tsx
// Purpose: menu button and bottom sheet for layouts under 1024px wide (passdown 2.2: "Transparency lives in
// the account/menu sheet" on phones). Lists the destinations that are not bottom tabs and holds the account
// control from wallet sign-in (T4), the profile balance with Deposit and Withdraw when signed in (T5), and the
// DataChip as a line. Built on the U0 BottomSheet, so focus is
// trapped while open, Escape closes it and focus returns to the menu button. Following a link closes the
// sheet. The trigger is the gold phone bar's 44px white menu pill (design brief section 2, MenuPill). Earn
// is listed last, greyed out as coming soon, the same as in the desktop bar.

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AccountControl } from "@/components/auth/account-control";
import { HeaderFunds } from "@/components/funds/header-funds";
import { BottomSheet } from "@/components/ui/dialog";
import { joinClassNames } from "@/lib/class-names";
import { SHELL_COPY } from "@/lib/interface-copy";
import {
  COMING_SOON_DESTINATIONS,
  isDestinationActive,
  PHONE_MENU_DESTINATIONS,
} from "@/lib/navigation";
import { ComingSoonNavItem } from "./coming-soon-nav-item";
import { DataChip } from "./data-chip";

export interface PhoneMenuProps {
  readonly className?: string;
}

export function PhoneMenu({ className }: PhoneMenuProps) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className={className}>
      <button
        type="button"
        aria-label={SHELL_COPY.openMenu}
        title={SHELL_COPY.openMenu}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(true);
        }}
        className="flex size-11 items-center justify-center rounded-phone-pill bg-white text-gold-ink shadow-phone-pill"
      >
        <Menu aria-hidden="true" className="size-5" strokeWidth={2.2} />
      </button>
      <BottomSheet isOpen={isOpen} onOpenChange={setIsOpen} title={SHELL_COPY.menuTitle}>
        <div className="flex flex-col gap-4">
          <AccountControl
            placement="phone-menu"
            className="flex"
            onBeforeAction={() => {
              setIsOpen(false);
            }}
          />
          <HeaderFunds
            placement="phone-menu"
            className="flex border-b pb-4"
            onBeforeOpen={() => {
              setIsOpen(false);
            }}
          />
          <DataChip variant="line" />
          <nav aria-label={SHELL_COPY.menuTitle}>
            <ul className="flex flex-col">
              {PHONE_MENU_DESTINATIONS.map((destination) => {
                const isActive = isDestinationActive(destination, pathname);
                const DestinationIcon = destination.icon;
                return (
                  <li key={destination.href}>
                    <Link
                      href={destination.href}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => {
                        setIsOpen(false);
                      }}
                      className={joinClassNames(
                        "flex h-11 items-center gap-3 rounded-input px-2 text-body transition-colors duration-150 hover:bg-canvas",
                        isActive ? "font-medium text-accent" : "text-ink",
                      )}
                    >
                      <DestinationIcon aria-hidden="true" className="size-5" strokeWidth={1.75} />
                      {destination.label}
                    </Link>
                  </li>
                );
              })}
              {COMING_SOON_DESTINATIONS.map((destination) => (
                <li key={destination.label}>
                  <ComingSoonNavItem destination={destination} placement="menu" />
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </BottomSheet>
    </div>
  );
}
