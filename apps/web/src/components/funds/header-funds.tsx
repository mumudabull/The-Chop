"use client";

// File: apps/web/src/components/funds/header-funds.tsx
// Purpose: the selected profile's idle USDC and the Deposit and Withdraw entry points (T5), for the desktop top
// bar and the phone menu sheet. Renders nothing unless a session is signed in. While a transfer is still being
// followed after its dialog was closed, the Deposit button becomes a "Transfer in progress" button that reopens
// the dialog, so the user can always get back to a transaction that has not settled. Must render under
// FundsProvider.

import { ArrowDownToLine, ArrowUpFromLine, LoaderCircle } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { joinClassNames } from "@/lib/class-names";
import type { TransferMode } from "@/lib/funds/funds-api";
import { FUNDS_COPY } from "@/lib/interface-copy";
import { formatUsdcBaseUnits } from "@/lib/number-format";
import type { AccountBalancesState } from "@/lib/session/use-account-balances";
import { useFunds } from "./funds-provider";

export type HeaderFundsPlacement = "top-bar" | "phone-menu";

export interface HeaderFundsProps {
  readonly placement: HeaderFundsPlacement;
  /** Display classes for the container, for example "hidden lg:flex". */
  readonly className?: string;
  /** Called before the dialog opens; the phone menu closes its sheet here so two sheets never stack. */
  readonly onBeforeOpen?: () => void;
}

export function HeaderFunds({ placement, className, onBeforeOpen }: HeaderFundsProps) {
  const { session } = useAuth();
  const { selectedProfileIndex, headerBalances, isDialogOpen, openDialog, runner } = useFunds();

  if (session.status !== "signed_in") {
    return null;
  }

  const openInMode = (mode: TransferMode): void => {
    onBeforeOpen?.();
    openDialog(mode);
  };

  // A run that is still being followed, or that ended while the dialog was closed, replaces Deposit and Withdraw with
  // a button that reopens it in the mode it started in. While the dialog is open the dialog itself shows the run.
  const runnerState = runner.state;
  const activeRunMode: TransferMode | null =
    isDialogOpen || runnerState.phase === "editing" ? null : runnerState.request.mode;
  const isRunInFlight = runnerState.phase === "in_progress";
  const runLabel = isRunInFlight
    ? FUNDS_COPY.headerTransferInProgress
    : runnerState.phase === "succeeded"
      ? FUNDS_COPY.headerTransferFinished
      : FUNDS_COPY.headerTransferNeedsAttention;
  const isPhoneMenu = placement === "phone-menu";

  return (
    <div
      role="group"
      aria-label={FUNDS_COPY.headerBalanceGroupLabel}
      className={joinClassNames(
        isPhoneMenu ? "flex-col items-stretch gap-3" : "items-center gap-2",
        className,
      )}
    >
      <HeaderBalance
        profileIndex={selectedProfileIndex}
        balances={headerBalances}
        isPhoneMenu={isPhoneMenu}
      />
      <div className={joinClassNames("flex gap-2", isPhoneMenu ? "w-full" : "items-center")}>
        {activeRunMode === null ? (
          <>
            <Button
              size={isPhoneMenu ? "default" : "compact"}
              leadingIcon={ArrowDownToLine}
              className={isPhoneMenu ? "flex-1" : undefined}
              onClick={() => {
                openInMode("deposit");
              }}
            >
              {FUNDS_COPY.headerDepositButton}
            </Button>
            <Button
              variant="secondary"
              size={isPhoneMenu ? "default" : "compact"}
              leadingIcon={ArrowUpFromLine}
              // The top bar is tight between 1024px and 1280px; Withdraw is also a tab inside the dialog.
              className={isPhoneMenu ? "flex-1" : "hidden xl:inline-flex"}
              onClick={() => {
                openInMode("withdraw");
              }}
            >
              {FUNDS_COPY.headerWithdrawButton}
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            size={isPhoneMenu ? "default" : "compact"}
            className={isPhoneMenu ? "flex-1" : undefined}
            onClick={() => {
              openInMode(activeRunMode);
            }}
          >
            {isRunInFlight ? (
              <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            ) : null}
            {runLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

interface HeaderBalanceProps {
  readonly profileIndex: number;
  readonly balances: AccountBalancesState;
  readonly isPhoneMenu: boolean;
}

function HeaderBalance({ profileIndex, balances, isPhoneMenu }: HeaderBalanceProps) {
  return (
    <div
      title={FUNDS_COPY.headerBalanceDescription}
      className={joinClassNames(
        "flex items-baseline gap-1.5 whitespace-nowrap",
        isPhoneMenu ? "justify-between" : "",
      )}
    >
      <span className="text-caption text-ink-muted">
        {FUNDS_COPY.headerBalanceLabel(profileIndex)}
      </span>
      <HeaderBalanceValue profileIndex={profileIndex} balances={balances} />
      <span className="sr-only">{FUNDS_COPY.headerBalanceDescription}</span>
    </div>
  );
}

function HeaderBalanceValue({
  profileIndex,
  balances,
}: {
  readonly profileIndex: number;
  readonly balances: AccountBalancesState;
}) {
  switch (balances.status) {
    case "idle":
    case "loading":
      return (
        <SkeletonGroup label={FUNDS_COPY.overviewLoading} className="inline-flex items-center">
          <Skeleton className="h-4 w-20" />
        </SkeletonGroup>
      );
    case "failed":
      return (
        <span className="text-caption text-ink-muted">{FUNDS_COPY.headerBalanceUnavailable}</span>
      );
    case "loaded": {
      // A profile Imperial does not list yet holds nothing: show zero rather than "unavailable".
      const profileBalance = balances.balances.profiles.find(
        (profile) => profile.profileIndex === profileIndex,
      );
      const baseUnits = profileBalance?.usdcBaseUnits ?? 0;
      return (
        <span className="text-body font-medium tabular-nums text-ink">
          {formatUsdcBaseUnits(baseUnits)} USDC
        </span>
      );
    }
  }
}
