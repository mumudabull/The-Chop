"use client";

// File: apps/web/src/components/funds/deposit-withdraw-dialog.tsx
// Purpose: the DepositWithdrawDialog (T5; UX/UI spec v1 section 3.4, passdown v2 2.4 e step 5): a modal from 768px
// wide and a bottom sheet on phones. It holds the form (mode, profile, amount) and, once a transfer starts, the
// progress steps in place of the form. Form values survive a failure, so Try again and Edit amount start from what
// the user entered; a confirmed transfer clears the amount, so the same transfer is never one click away again. It cannot be dismissed while the wallet prompt is open or a request is in flight; while Solana
// confirms, closing is allowed and the confirmation keeps being followed by FundsProvider.

import { ArrowDownToLine, ArrowUpFromLine, RotateCw } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { BottomSheet, Dialog } from "@/components/ui/dialog";
import {
  checkAmount,
  isTransferBusy,
  maximumForMode,
  type TransferFlowState,
} from "@/lib/funds/transfer-flow";
import { useFundsOverview } from "@/lib/funds/use-funds-overview";
import { formatUsdcAmount } from "@/lib/funds/usdc-amount";
import { FUNDS_COPY, RATE_LIMIT_COPY, SESSION_COPY } from "@/lib/interface-copy";
import type { AccountBalancesState } from "@/lib/session/use-account-balances";
import { useMediaQuery } from "@/lib/use-media-query";
import { useAuth } from "@/components/auth/auth-provider";
import { useFunds } from "./funds-provider";
import type { ProfileOption } from "./profile-selector";
import { TransferForm } from "./transfer-form";
import { TransferProgress } from "./transfer-progress";

const PROFILE_INDEXES = [0, 1, 2, 3, 4, 5] as const;

/** Profile options from the overview when loaded, otherwise from the header balances, otherwise bare indexes. */
function buildProfileOptions(
  overviewProfiles: readonly ProfileOption[] | null,
  headerBalances: AccountBalancesState,
): readonly ProfileOption[] {
  if (overviewProfiles !== null) {
    return overviewProfiles;
  }
  return PROFILE_INDEXES.map((profileIndex) => ({
    profileIndex,
    name: null,
    marginMode: null,
    idleUsdcBaseUnits:
      headerBalances.status === "loaded"
        ? (headerBalances.balances.profiles.find((profile) => profile.profileIndex === profileIndex)
            ?.usdcBaseUnits ?? 0)
        : null,
  }));
}

/** Seconds until a rate-limited Try again is allowed, ticking once a second; 0 when it is allowed now. */
function useRetryWaitSeconds(state: TransferFlowState): number {
  const retryAt = state.phase === "failed" ? state.failure.retryAvailableAtMilliseconds : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (retryAt === null) {
      return;
    }
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1_000);
    return () => {
      clearInterval(timer);
    };
  }, [retryAt]);
  return retryAt === null ? 0 : Math.max(0, Math.ceil((retryAt - now) / 1000));
}

export interface DepositWithdrawDialogProps {
  /** The signed-in wallet; the dialog only exists while signed in. */
  readonly wallet: string;
}

export function DepositWithdrawDialog({ wallet }: DepositWithdrawDialogProps) {
  const {
    selectedProfileIndex,
    selectProfile,
    headerBalances,
    isDialogOpen,
    dialogMode,
    setDialogMode,
    closeDialog,
    refreshNumber,
    runner,
  } = useFunds();
  const { reopenExpiredSheet } = useAuth();
  const isWide = useMediaQuery("(min-width: 768px)", true);
  const formId = useId();
  const [amountText, setAmountText] = useState("");
  const [overviewRetryNumber, setOverviewRetryNumber] = useState(0);

  const overview = useFundsOverview(
    wallet,
    selectedProfileIndex,
    isDialogOpen,
    refreshNumber * 1_000 + overviewRetryNumber,
  );
  const loadedOverview = overview.status === "loaded" ? overview.overview : null;
  const maximumBaseUnits =
    loadedOverview === null ? null : maximumForMode(loadedOverview, dialogMode);
  const amountCheck = useMemo(
    () => checkAmount(amountText, dialogMode, maximumBaseUnits),
    [amountText, dialogMode, maximumBaseUnits],
  );
  const profileOptions = useMemo(
    () => buildProfileOptions(loadedOverview?.profiles ?? null, headerBalances),
    [loadedOverview, headerBalances],
  );

  const { state } = runner;

  // A confirmed transfer clears the amount (React's "adjust state when a value changes" pattern, during render).
  const [previousPhase, setPreviousPhase] = useState(state.phase);
  if (previousPhase !== state.phase) {
    setPreviousPhase(state.phase);
    if (state.phase === "succeeded") {
      setAmountText("");
    }
  }

  const retryWaitSeconds = useRetryWaitSeconds(state);
  const isBusy = isTransferBusy(state);
  const title = dialogMode === "deposit" ? FUNDS_COPY.depositTitle : FUNDS_COPY.withdrawTitle;

  const startTransfer = (): void => {
    // Only a visible form in the editing phase may start a transfer.
    if (
      !isDialogOpen ||
      state.phase !== "editing" ||
      amountCheck.baseUnits === null ||
      !amountCheck.canSubmit
    ) {
      return;
    }
    runner.start({
      mode: dialogMode,
      profileIndex: selectedProfileIndex,
      amountBaseUnits: amountCheck.baseUnits,
    });
  };

  const submitLabel =
    amountCheck.baseUnits !== null && amountCheck.baseUnits > 0
      ? dialogMode === "deposit"
        ? FUNDS_COPY.depositButton(formatUsdcAmount(amountCheck.baseUnits))
        : FUNDS_COPY.withdrawButton(formatUsdcAmount(amountCheck.baseUnits))
      : dialogMode === "deposit"
        ? FUNDS_COPY.depositButtonEmpty
        : FUNDS_COPY.withdrawButtonEmpty;

  // Every footer button carries its own key. Without them React reuses one <button> element across phases: pressing
  // Done (type="button") re-rendered that same element as the type="submit" button of the reset form before the
  // browser ran the click's default action, which submitted the form again and started a second, identical
  // transfer. Found by scripts/e2e-funds.mjs.
  const footer =
    state.phase === "editing" ? (
      <Button
        key="submit"
        type="submit"
        form={formId}
        leadingIcon={dialogMode === "deposit" ? ArrowDownToLine : ArrowUpFromLine}
        disabled={!amountCheck.canSubmit}
        className="w-full"
        data-testid="transfer-submit"
      >
        {submitLabel}
      </Button>
    ) : state.phase === "succeeded" ? (
      <Button key="done-succeeded" className="w-full md:w-auto" onClick={closeDialog}>
        {FUNDS_COPY.done}
      </Button>
    ) : state.phase === "failed" ? (
      <>
        <Button key="edit-amount" variant="secondary" onClick={runner.reset}>
          {FUNDS_COPY.editAmount}
        </Button>
        {state.failure.sessionEnded ? (
          <Button
            key="sign-in-again"
            leadingIcon={RotateCw}
            onClick={() => {
              closeDialog();
              reopenExpiredSheet();
            }}
          >
            {SESSION_COPY.signInAgain}
          </Button>
        ) : state.failure.recovery === "rebuild" ? (
          <Button
            key="try-again"
            leadingIcon={RotateCw}
            disabled={retryWaitSeconds > 0}
            onClick={() => {
              runner.start(state.request);
            }}
          >
            {retryWaitSeconds > 0
              ? RATE_LIMIT_COPY.tryAgainIn(retryWaitSeconds)
              : FUNDS_COPY.tryAgain}
          </Button>
        ) : (
          <Button key="done-check-explorer" onClick={closeDialog}>
            {FUNDS_COPY.done}
          </Button>
        )}
      </>
    ) : undefined;

  const Surface = isWide ? Dialog : BottomSheet;

  return (
    <Surface
      isOpen={isDialogOpen}
      onOpenChange={(nextIsOpen) => {
        if (!nextIsOpen) {
          closeDialog();
        }
      }}
      isDismissible={!isBusy}
      title={title}
      footer={footer}
    >
      {state.phase === "editing" ? (
        <TransferForm
          formId={formId}
          mode={dialogMode}
          onModeChange={setDialogMode}
          profileIndex={selectedProfileIndex}
          onProfileChange={selectProfile}
          profileOptions={profileOptions}
          overview={overview}
          onRetryOverview={() => {
            setOverviewRetryNumber((current) => current + 1);
          }}
          amountText={amountText}
          onAmountTextChange={setAmountText}
          amountCheck={amountCheck}
          maximumBaseUnits={maximumBaseUnits}
          onSubmit={startTransfer}
        />
      ) : (
        <TransferProgress state={state} />
      )}
    </Surface>
  );
}
