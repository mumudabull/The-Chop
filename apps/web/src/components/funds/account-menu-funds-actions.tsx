"use client";

// File: apps/web/src/components/funds/account-menu-funds-actions.tsx
// Purpose: Deposit and Withdraw buttons for the desktop account menu panel (T5). The gold top bar only has room for
// the header balance and Deposit from 1280px wide, so the account menu is where both actions are reachable at every
// desktop width. Each button closes the menu, then opens the DepositWithdrawDialog on its tab. Must render under
// FundsProvider.

import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FUNDS_COPY } from "@/lib/interface-copy";
import type { TransferMode } from "@/lib/funds/funds-api";
import { useFunds } from "./funds-provider";

export interface AccountMenuFundsActionsProps {
  /** Closes the account menu; called before the dialog opens so focus moves cleanly to the dialog. */
  readonly closeMenu: () => void;
}

export function AccountMenuFundsActions({ closeMenu }: AccountMenuFundsActionsProps) {
  const { openDialog } = useFunds();
  const open = (mode: TransferMode): void => {
    closeMenu();
    openDialog(mode);
  };
  return (
    <div className="flex gap-2">
      <Button
        leadingIcon={ArrowDownToLine}
        className="flex-1"
        onClick={() => {
          open("deposit");
        }}
      >
        {FUNDS_COPY.headerDepositButton}
      </Button>
      <Button
        variant="secondary"
        leadingIcon={ArrowUpFromLine}
        className="flex-1"
        onClick={() => {
          open("withdraw");
        }}
      >
        {FUNDS_COPY.headerWithdrawButton}
      </Button>
    </div>
  );
}
