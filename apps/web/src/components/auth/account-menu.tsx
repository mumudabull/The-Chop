"use client";

// File: apps/web/src/components/auth/account-menu.tsx
// Purpose: the AccountMenu (passdown 2.4 e: address with copy, profile, disconnect, Transparency, Rewards). A
// disclosure button showing the short address opens a panel with the full address, the wallet's idle USDC across
// profiles, optional actions and navigation links supplied by the shell (T5 puts Deposit and Withdraw there), and
// Disconnect, which clears the memory session.
// Escape or a click outside closes it and returns focus to the button. Presentation only: the caller passes the
// balance state and the disconnect action, so the /dev/ui gallery can render every state.

import { ChevronDown, LogOut, Wallet } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { ACCOUNT_MENU_COPY } from "@/lib/interface-copy";
import { formatUsdcBaseUnits } from "@/lib/number-format";
import type { AccountBalancesState } from "@/lib/session/use-account-balances";
import { shortenAddress } from "@/lib/session/session-store";

export interface AccountMenuLink {
  readonly href: string;
  readonly label: string;
}

export interface AccountMenuProps {
  readonly address: string;
  readonly balances: AccountBalancesState;
  /** Called with true when the panel opens (the caller reads balances then) and false when it closes. */
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly onDisconnect: () => void;
  /** Links the app shell adds, for example Transparency and Rewards. Omitted until those routes exist. */
  readonly links?: readonly AccountMenuLink[];
  /**
   * Extra actions shown under the idle USDC, rendered with a function that closes the menu (for example Deposit and
   * Withdraw, which close the menu before opening their dialog).
   */
  readonly actions?: (closeMenu: () => void) => ReactNode;
  /** Starts open; for the /dev/ui gallery only. */
  readonly initiallyOpen?: boolean;
}

export function AccountMenu({
  address,
  balances,
  onOpenChange,
  onDisconnect,
  links = [],
  actions,
  initiallyOpen = false,
}: AccountMenuProps) {
  const [isOpen, setIsOpen] = useState(initiallyOpen);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const shortAddress = shortenAddress(address);

  const setOpen = (nextIsOpen: boolean): void => {
    setIsOpen(nextIsOpen);
    onOpenChange(nextIsOpen);
  };

  // Close on Escape (focus back to the button) and on any pointer press outside the menu.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setIsOpen(false);
        onOpenChange(false);
        buttonRef.current?.focus();
      }
    };
    const handlePointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && containerRef.current?.contains(event.target) !== true) {
        setIsOpen(false);
        onOpenChange(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isOpen, onOpenChange]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        aria-label={ACCOUNT_MENU_COPY.openMenu(shortAddress)}
        data-testid="account-menu-button"
        onClick={() => {
          setOpen(!isOpen);
        }}
        className="inline-flex h-11 items-center gap-2 rounded-input border border-hairline bg-surface px-3 text-body font-medium text-ink transition-colors duration-150 hover:bg-canvas md:h-9"
      >
        <Wallet aria-hidden="true" className="size-4 text-ink-muted" strokeWidth={1.75} />
        <span>{shortAddress}</span>
        <ChevronDown aria-hidden="true" className="size-4 text-ink-muted" strokeWidth={1.75} />
      </button>

      {isOpen ? (
        <div
          id={panelId}
          className="absolute right-0 z-20 mt-2 flex w-[min(20rem,calc(100vw-1.5rem))] flex-col gap-4 rounded-card border border-hairline bg-surface p-4"
        >
          <div className="flex flex-col gap-2">
            <p className="text-caption text-ink-muted">{ACCOUNT_MENU_COPY.walletAddress}</p>
            <p
              className="font-mono text-table break-all text-ink"
              data-testid="account-menu-address"
            >
              {address}
            </p>
            <CopyButton
              value={address}
              label={ACCOUNT_MENU_COPY.copyAddress}
              className="self-start"
            />
          </div>

          <div className="flex flex-col gap-1 border-t border-hairline pt-3">
            <p className="text-caption text-ink-muted">{ACCOUNT_MENU_COPY.idleUsdc}</p>
            <IdleUsdcValue balances={balances} />
            <p className="text-caption text-ink-muted">{ACCOUNT_MENU_COPY.idleUsdcCaption}</p>
          </div>

          {actions === undefined ? null : (
            <div className="border-t border-hairline pt-3">
              {actions(() => {
                setOpen(false);
              })}
            </div>
          )}

          {links.length > 0 ? (
            <nav
              aria-label={ACCOUNT_MENU_COPY.openMenu(shortAddress)}
              className="border-t border-hairline pt-3"
            >
              <ul className="flex flex-col">
                {links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="flex min-h-11 items-center text-body text-accent underline-offset-4 hover:underline md:min-h-8"
                      onClick={() => {
                        setOpen(false);
                      }}
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}

          <div className="border-t border-hairline pt-3">
            <Button
              variant="secondary"
              leadingIcon={LogOut}
              className="w-full"
              onClick={() => {
                setOpen(false);
                onDisconnect();
              }}
            >
              {ACCOUNT_MENU_COPY.disconnect}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The idle USDC line of the account panel; also used by the phone account sheet. */
export function IdleUsdcValue({ balances }: { readonly balances: AccountBalancesState }) {
  switch (balances.status) {
    case "idle":
    case "loading":
      return (
        <SkeletonGroup label={ACCOUNT_MENU_COPY.idleUsdc}>
          <Skeleton className="h-5 w-24" />
        </SkeletonGroup>
      );
    case "loaded":
      return (
        <p className="text-heading text-ink" data-testid="account-menu-idle-usdc">
          {formatUsdcBaseUnits(balances.balances.totalIdleUsdcBaseUnits)} USDC
        </p>
      );
    case "failed":
      return (
        <p className="text-body text-ink-muted" role="status">
          {ACCOUNT_MENU_COPY.balancesUnavailable}
        </p>
      );
  }
}
