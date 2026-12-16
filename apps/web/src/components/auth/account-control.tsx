"use client";

// File: apps/web/src/components/auth/account-control.tsx
// Purpose: the account control for the top bar (T4), built to drop into U1's TopNav unchanged: "Connect wallet"
// when signed out, the AccountMenu when signed in, and "Sign in again" after a session ended (it reopens the
// re-sign sheet). Must render under AuthProvider. It keeps U1's slot API (placement and className on a
// data-account-slot container), so the shell's placeholder can be swapped for this component without changes.

import { RotateCw, Wallet } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { CONNECT_COPY, SESSION_COPY } from "@/lib/interface-copy";
import { useAccountBalances } from "@/lib/session/use-account-balances";
import { joinClassNames } from "@/lib/class-names";
import { AccountMenu, type AccountMenuLink, type AccountMenuProps } from "./account-menu";
import { useAuth } from "./auth-provider";

/** Where the control is rendered: the right end of the desktop top bar, or the phone menu sheet (U1). */
export type AccountControlPlacement = "top-bar" | "phone-menu";

export interface AccountControlProps {
  /** Which shell slot this instance fills; defaults to the top bar. */
  readonly placement?: AccountControlPlacement;
  /** Classes for the slot container, the display rule (for example "flex" or "hidden lg:flex"); the slot sets none itself. */
  readonly className?: string;
  /** Links for the account menu, for example Transparency and Rewards once those routes exist (U1). */
  readonly menuLinks?: readonly AccountMenuLink[];
  /**
   * Called before this control opens a sign-in dialog or disconnects. The phone menu sheet passes its own close
   * function here, so the connect dialog never opens stacked on top of the sheet.
   */
  readonly onBeforeAction?: () => void;
  /**
   * Variant of the "Connect wallet" button. The gold desktop top bar passes "contrast" so the button does not
   * vanish into the gold; everywhere else the default gold primary is used.
   */
  readonly connectButtonVariant?: ButtonVariant;
  /** Actions for the account menu panel (the top bar passes Deposit and Withdraw, T5). */
  readonly menuActions?: AccountMenuProps["actions"];
}

interface AccountControlContentProps {
  readonly menuLinks?: readonly AccountMenuLink[];
  readonly menuActions?: AccountMenuProps["actions"];
  readonly onBeforeAction?: () => void;
  readonly connectButtonVariant: ButtonVariant;
}

export function AccountControl({
  placement = "top-bar",
  className,
  menuLinks,
  menuActions,
  onBeforeAction,
  connectButtonVariant = "primary",
}: AccountControlProps) {
  return (
    <div data-account-slot={placement} className={joinClassNames("items-center gap-2", className)}>
      <AccountControlContent
        connectButtonVariant={connectButtonVariant}
        {...(menuLinks === undefined ? {} : { menuLinks })}
        {...(menuActions === undefined ? {} : { menuActions })}
        {...(onBeforeAction === undefined ? {} : { onBeforeAction })}
      />
    </div>
  );
}

function AccountControlContent({
  menuLinks,
  menuActions,
  onBeforeAction,
  connectButtonVariant,
}: AccountControlContentProps) {
  const { session, openConnect, reopenExpiredSheet, signOut } = useAuth();
  // Each opening of the menu reads balances once; null while the menu is closed.
  const [balancesRequestNumber, setBalancesRequestNumber] = useState<number | null>(null);
  const openCountRef = useRef(0);
  const signedInWallet = session.status === "signed_in" ? session.wallet : null;
  const balances = useAccountBalances(balancesRequestNumber, signedInWallet);
  const handleMenuOpenChange = useCallback((nextIsOpen: boolean) => {
    if (nextIsOpen) {
      openCountRef.current += 1;
      setBalancesRequestNumber(openCountRef.current);
    } else {
      setBalancesRequestNumber(null);
    }
  }, []);

  switch (session.status) {
    case "signed_out":
      return (
        <Button
          variant={connectButtonVariant}
          leadingIcon={Wallet}
          onClick={() => {
            onBeforeAction?.();
            openConnect();
          }}
        >
          {CONNECT_COPY.connectWallet}
        </Button>
      );
    case "expired":
      return (
        <Button
          variant="secondary"
          leadingIcon={RotateCw}
          onClick={() => {
            onBeforeAction?.();
            reopenExpiredSheet();
          }}
        >
          {SESSION_COPY.signInAgain}
        </Button>
      );
    case "signed_in":
      return (
        <AccountMenu
          // A new wallet starts with a closed menu and fresh balances.
          key={session.wallet}
          address={session.wallet}
          balances={balances}
          onOpenChange={handleMenuOpenChange}
          onDisconnect={() => {
            onBeforeAction?.();
            signOut();
          }}
          {...(menuLinks === undefined ? {} : { links: menuLinks })}
          {...(menuActions === undefined ? {} : { actions: menuActions })}
        />
      );
  }
}
