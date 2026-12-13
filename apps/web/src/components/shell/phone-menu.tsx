"use client";

// File: apps/web/src/components/shell/phone-menu.tsx
// Purpose: menu button and bottom sheet for layouts under 1024px wide (passdown 2.2: "Transparency lives in
// the account/menu sheet" on phones). Lists the destinations that are not bottom tabs and holds the account
// control from wallet sign-in (T4) and, when signed in, the profile balance with Deposit and Withdraw (T5).
// Built on the U0 BottomSheet, so focus is trapped while open, Escape
// closes it and focus returns to the menu button. Following a link closes the sheet.

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AccountControl } from "@/components/auth/account-control";
import { HeaderFunds } from "@/components/funds/header-funds";
import { IconButton } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/dialog";
import { joinClassNames } from "@/lib/class-names";
import { SHELL_COPY } from "@/lib/interface-copy";
import { isDestinationActive, PHONE_MENU_DESTINATIONS } from "@/lib/navigation";

export interface PhoneMenuProps {
  readonly className?: string;
}

export function PhoneMenu({ className }: PhoneMenuProps) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className={className}>
      <IconButton
        icon={Menu}
        label={SHELL_COPY.openMenu}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(true);
        }}
      />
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
            </ul>
          </nav>
        </div>
      </BottomSheet>
    </div>
  );
}
