"use client";

// File: apps/web/src/components/shell/phone-account-sheet.tsx
// Purpose: PhoneAccountSheet, the bottom sheet the gold phone bar's avatar opens for a signed-in wallet
// (design brief section 2, AvatarButton): the full address with a copy button, the wallet's idle USDC
// across profiles, and Disconnect, which clears the memory session. It shows the same facts as the desktop
// AccountMenu panel, laid out for a phone, on the U0 BottomSheet (focus trap, Escape, focus return).

import { LogOut } from "lucide-react";
import { IdleUsdcValue } from "@/components/auth/account-menu";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { BottomSheet } from "@/components/ui/dialog";
import { ACCOUNT_MENU_COPY, PHONE_SHELL_COPY } from "@/lib/interface-copy";
import type { AccountBalancesState } from "@/lib/session/use-account-balances";

export interface PhoneAccountSheetProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (nextIsOpen: boolean) => void;
  readonly address: string;
  readonly balances: AccountBalancesState;
  readonly onDisconnect: () => void;
}

export function PhoneAccountSheet({
  isOpen,
  onOpenChange,
  address,
  balances,
  onDisconnect,
}: PhoneAccountSheetProps) {
  return (
    <BottomSheet
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={PHONE_SHELL_COPY.accountSheetTitle}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <p className="text-caption text-ink-muted">{ACCOUNT_MENU_COPY.walletAddress}</p>
          <p
            className="font-mono text-table break-all text-ink"
            data-testid="phone-account-address"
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
        <div className="border-t border-hairline pt-3">
          <Button
            variant="secondary"
            leadingIcon={LogOut}
            className="w-full"
            onClick={() => {
              onOpenChange(false);
              onDisconnect();
            }}
          >
            {ACCOUNT_MENU_COPY.disconnect}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
