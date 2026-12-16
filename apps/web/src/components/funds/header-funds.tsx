"use client";

// File: apps/web/src/components/funds/header-funds.tsx
// Purpose: the selected profile's idle USDC and the Deposit and Withdraw entry points (T5), for the desktop top
// bar and the phone menu sheet. Renders nothing unless a session is signed in. While a transfer is still being
// followed after its dialog was closed, the Deposit button becomes a "Transfer in progress" button that reopens
// the dialog, so the user can always get back to a transaction that has not settled. In the top bar it sits on the
// gold desktop bar, so it uses the bar's ink tones and the contrast button (ink fill, gold text); in the phone menu
// sheet it uses the default surface styles.
//
// The gold bar is tight (measured by scripts/e2e-funds.mjs, which fails if the signed-in bar overflows), so the top
// bar version grows with the width: from 1024px it shows nothing (Deposit and Withdraw are in the account menu,
// components/funds/account-menu-funds-actions.tsx); 1280px shows the balance and a labelled Deposit; from 1440px
// the points pill takes that room, so Deposit becomes an icon; from 1760px the profile label and Withdraw join. Must render under
// FundsProvider.

import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button, IconButton } from "@/components/ui/button";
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

// Top-bar visibility by width. Each control sits in a span that is either `display: none` or `display: contents`,
// because the buttons' own `inline-flex` would otherwise override a `hidden` class on the button itself.
// Windows are written as ranges (xl:max-2xl, 2xl:max-[1759px]) so a named breakpoint never competes with the
// arbitrary 1760px one, whose rule Tailwind emits before the named ones.
const TEXT_DEPOSIT_VISIBILITY = "hidden xl:max-2xl:contents min-[1760px]:contents";
const ICON_DEPOSIT_VISIBILITY = "hidden 2xl:max-[1759px]:contents";
const WIDEST_ONLY_VISIBILITY = "hidden min-[1760px]:contents";
const BELOW_WIDEST_VISIBILITY = "hidden xl:max-[1759px]:contents";

/** In the top bar, shows its child only at the widths `visibility` allows; in the phone menu, always. */
function ShownFrom({
  visibility,
  isPhoneMenu,
  children,
}: {
  readonly visibility: string;
  readonly isPhoneMenu: boolean;
  readonly children: ReactNode;
}) {
  return isPhoneMenu ? children : <span className={visibility}>{children}</span>;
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
  const RunIcon = isRunInFlight
    ? LoaderCircle
    : runnerState.phase === "succeeded"
      ? CircleCheck
      : CircleAlert;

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
            <ShownFrom visibility={TEXT_DEPOSIT_VISIBILITY} isPhoneMenu={isPhoneMenu}>
              <Button
                variant={isPhoneMenu ? "primary" : "contrast"}
                size={isPhoneMenu ? "default" : "compact"}
                leadingIcon={ArrowDownToLine}
                className={isPhoneMenu ? "flex-1" : undefined}
                onClick={() => {
                  openInMode("deposit");
                }}
              >
                {FUNDS_COPY.headerDepositButton}
              </Button>
            </ShownFrom>
            {isPhoneMenu ? null : (
              <span className={ICON_DEPOSIT_VISIBILITY}>
                <IconButton
                  icon={ArrowDownToLine}
                  label={FUNDS_COPY.headerDepositButton}
                  variant="contrast"
                  size="compact"
                  onClick={() => {
                    openInMode("deposit");
                  }}
                />
              </span>
            )}
            <ShownFrom visibility={WIDEST_ONLY_VISIBILITY} isPhoneMenu={isPhoneMenu}>
              <Button
                variant="secondary"
                size={isPhoneMenu ? "default" : "compact"}
                leadingIcon={ArrowUpFromLine}
                className={isPhoneMenu ? "flex-1" : undefined}
                onClick={() => {
                  openInMode("withdraw");
                }}
              >
                {FUNDS_COPY.headerWithdrawButton}
              </Button>
            </ShownFrom>
          </>
        ) : (
          <>
            <ShownFrom visibility={WIDEST_ONLY_VISIBILITY} isPhoneMenu={isPhoneMenu}>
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
            </ShownFrom>
            {isPhoneMenu ? null : (
              <span className={BELOW_WIDEST_VISIBILITY}>
                <IconButton
                  icon={RunIcon}
                  label={runLabel}
                  variant="secondary"
                  size="compact"
                  onClick={() => {
                    openInMode(activeRunMode);
                  }}
                />
              </span>
            )}
          </>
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
        "items-baseline gap-1.5 whitespace-nowrap",
        isPhoneMenu ? "flex justify-between" : "hidden xl:flex",
      )}
    >
      <span
        className={joinClassNames(
          "text-caption",
          isPhoneMenu ? "text-ink-muted" : "hidden text-gold-ink-soft min-[1760px]:inline",
        )}
      >
        {FUNDS_COPY.headerBalanceLabel(profileIndex)}
      </span>
      <HeaderBalanceValue
        profileIndex={profileIndex}
        balances={balances}
        isPhoneMenu={isPhoneMenu}
      />
      <span className="sr-only">{FUNDS_COPY.headerBalanceDescription}</span>
    </div>
  );
}

function HeaderBalanceValue({
  profileIndex,
  balances,
  isPhoneMenu,
}: {
  readonly profileIndex: number;
  readonly balances: AccountBalancesState;
  readonly isPhoneMenu: boolean;
}) {
  // The top bar is gold: its ink tones keep the text readable there (gold-ink on gold-400 is 9.0:1).
  const valueTone = isPhoneMenu ? "text-ink" : "text-gold-ink";
  const mutedTone = isPhoneMenu ? "text-ink-muted" : "text-gold-ink-soft";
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
        <span className={joinClassNames("text-caption", mutedTone)}>
          {FUNDS_COPY.headerBalanceUnavailable}
        </span>
      );
    case "loaded": {
      // A profile Imperial does not list yet holds nothing: show zero rather than "unavailable".
      const profileBalance = balances.balances.profiles.find(
        (profile) => profile.profileIndex === profileIndex,
      );
      const baseUnits = profileBalance?.usdcBaseUnits ?? 0;
      return (
        <span className={joinClassNames("text-body font-medium tabular-nums", valueTone)}>
          {formatUsdcBaseUnits(baseUnits)} USDC
        </span>
      );
    }
  }
}
