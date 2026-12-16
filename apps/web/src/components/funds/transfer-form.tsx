"use client";

// File: apps/web/src/components/funds/transfer-form.tsx
// Purpose: the form inside the DepositWithdrawDialog (T5; UX/UI spec v1 section 3.4): Deposit or Withdraw, the
// profile, the amount with 25% / 50% / Max, the wallet balance (deposit) or Withdrawable now and Equity (withdraw),
// the USDC-only and profit-hold notices, and the Network fee and You will sign rows. Presentation only: the dialog
// passes the overview state and handlers, so the /dev/ui gallery can render every state. No SOL balance and no swap
// suggestion appear anywhere (spec 3.4, item 5).

import type { SubmitEvent } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { TimeText } from "@/components/ui/time-text";
import type { FundsOverview, TransferMode } from "@/lib/funds/funds-api";
import { deriveWithdrawal, type AmountCheck } from "@/lib/funds/transfer-flow";
import type { FundsOverviewState } from "@/lib/funds/use-funds-overview";
import {
  USDC_DECIMALS,
  baseUnitsToInputText,
  formatUsdcAmount,
  shareOfBaseUnits,
} from "@/lib/funds/usdc-amount";
import { ERROR_STATE_COPY, FUNDS_COPY } from "@/lib/interface-copy";
import { formatUsdcBaseUnits } from "@/lib/number-format";
import { ProfileSelector, type ProfileOption } from "./profile-selector";

export interface TransferFormProps {
  /** id of the <form>, so the dialog's footer button can submit it. */
  readonly formId: string;
  readonly mode: TransferMode;
  readonly onModeChange: (mode: TransferMode) => void;
  readonly profileIndex: number;
  readonly onProfileChange: (profileIndex: number) => void;
  /** Profiles for the selector; from the overview, or the header balances while the overview loads. */
  readonly profileOptions: readonly ProfileOption[];
  readonly overview: FundsOverviewState;
  readonly onRetryOverview: () => void;
  readonly amountText: string;
  readonly onAmountTextChange: (text: string) => void;
  readonly amountCheck: AmountCheck;
  /** Wallet USDC (deposit) or withdrawable now (withdraw); null when unknown. */
  readonly maximumBaseUnits: number | null;
  readonly onSubmit: () => void;
}

const MODE_OPTIONS = [
  { value: "deposit", label: FUNDS_COPY.depositTab },
  { value: "withdraw", label: FUNDS_COPY.withdrawTab },
] as const;

const SHARES = [
  { percent: 25, label: FUNDS_COPY.quarterShare },
  { percent: 50, label: FUNDS_COPY.halfShare },
  { percent: 100, label: FUNDS_COPY.maximumShare },
] as const;

export function TransferForm({
  formId,
  mode,
  onModeChange,
  profileIndex,
  onProfileChange,
  profileOptions,
  overview,
  onRetryOverview,
  amountText,
  onAmountTextChange,
  amountCheck,
  maximumBaseUnits,
  onSubmit,
}: TransferFormProps) {
  const loadedOverview = overview.status === "loaded" ? overview.overview : null;
  const helperText =
    loadedOverview === null
      ? undefined
      : mode === "deposit"
        ? loadedOverview.walletUsdc.status === "available"
          ? FUNDS_COPY.walletBalance(formatUsdcBaseUnits(loadedOverview.walletUsdc.baseUnits))
          : FUNDS_COPY.walletBalanceUnavailable
        : `${FUNDS_COPY.withdrawableNowLabel} ${formatUsdcBaseUnits(deriveWithdrawal(loadedOverview).withdrawableNowBaseUnits)} USDC`;

  return (
    <form
      id={formId}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (amountCheck.canSubmit) {
          onSubmit();
        }
      }}
    >
      <Segmented
        label={FUNDS_COPY.modeLabel}
        options={MODE_OPTIONS}
        value={mode}
        onValueChange={onModeChange}
        isFullWidth
      />

      <ProfileSelector
        label={mode === "deposit" ? FUNDS_COPY.toProfileLabel : FUNDS_COPY.fromProfileLabel}
        profiles={profileOptions}
        value={profileIndex}
        onValueChange={onProfileChange}
      />

      <div className="flex flex-col gap-2">
        <NumberInput
          label={FUNDS_COPY.amountLabel}
          value={amountText}
          onValueChange={onAmountTextChange}
          maximumFractionDigits={USDC_DECIMALS}
          unit="USDC"
          placeholder="0.00"
          name="amount"
          {...(helperText === undefined ? {} : { helperText })}
          {...(amountCheck.error === null ? {} : { errorText: amountCheck.error })}
        />
        <div className="flex gap-2" role="group" aria-label={FUNDS_COPY.amountShortcutsLabel}>
          {SHARES.map((share) => (
            <Button
              key={share.percent}
              variant="secondary"
              size="compact"
              disabled={maximumBaseUnits === null || maximumBaseUnits === 0}
              onClick={() => {
                if (maximumBaseUnits !== null) {
                  onAmountTextChange(
                    baseUnitsToInputText(shareOfBaseUnits(maximumBaseUnits, share.percent)),
                  );
                }
              }}
            >
              {share.label}
            </Button>
          ))}
        </div>
      </div>

      <OverviewDetails mode={mode} overview={overview} onRetry={onRetryOverview} />

      {mode === "deposit" ? (
        <Banner tone="info" title={FUNDS_COPY.usdcOnlyNotice} />
      ) : (
        <Banner tone="notice" title={FUNDS_COPY.profitHoldNotice} />
      )}

      <dl className="flex flex-col gap-2 border-t border-hairline pt-3 text-body">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-muted">{FUNDS_COPY.networkFeeLabel}</dt>
          {/* Spec 3.4 item 2: chop-api never passes feePayer, so Imperial sponsors the fee. The runner stops before
              the wallet prompt if a build ever comes back with the wallet as fee payer. */}
          <dd className="text-ink">{FUNDS_COPY.networkFeePaidByImperial}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-muted">{FUNDS_COPY.youWillSignLabel}</dt>
          <dd className="text-right text-ink">{FUNDS_COPY.youWillSign}</dd>
        </div>
      </dl>
    </form>
  );
}

/** The figures under the amount: skeletons while loading, an error with Retry, or the Withdraw tab's rows. */
function OverviewDetails({
  mode,
  overview,
  onRetry,
}: {
  readonly mode: TransferMode;
  readonly overview: FundsOverviewState;
  readonly onRetry: () => void;
}) {
  switch (overview.status) {
    case "idle":
    case "loading":
      return (
        <SkeletonGroup label={FUNDS_COPY.overviewLoading} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-48" />
          {mode === "withdraw" ? <Skeleton className="h-4 w-40" /> : null}
        </SkeletonGroup>
      );
    case "failed":
      return (
        <Banner
          tone="critical"
          title={FUNDS_COPY.overviewFailedTitle}
          isLiveAnnouncement
          action={
            <Button variant="secondary" size="compact" onClick={onRetry}>
              {ERROR_STATE_COPY.retry}
            </Button>
          }
        >
          {overview.failure.message}
        </Banner>
      );
    case "loaded":
      return mode === "withdraw" ? <WithdrawalDetails overview={overview.overview} /> : null;
  }
}

function WithdrawalDetails({ overview }: { readonly overview: FundsOverview }) {
  const withdrawal = deriveWithdrawal(overview);
  return (
    <div className="flex flex-col gap-3">
      <dl className="divide-y divide-hairline rounded-card border bg-surface text-body">
        <div className="flex items-baseline justify-between gap-4 px-3 py-2">
          <dt className="text-ink-muted">{FUNDS_COPY.withdrawableNowLabel}</dt>
          <dd className="text-ink tabular-nums" data-testid="withdrawable-now">
            {formatUsdcBaseUnits(withdrawal.withdrawableNowBaseUnits)} USDC
          </dd>
        </div>
        <div className="flex flex-col gap-1 px-3 py-2">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-ink-muted">{FUNDS_COPY.equityLabel}</dt>
            <dd className="text-ink tabular-nums">
              {withdrawal.equityBaseUnits === null
                ? ERROR_STATE_COPY.source
                : `${formatSignedUsdc(withdrawal.equityBaseUnits)} USDC`}
            </dd>
          </div>
          <p className="text-caption text-ink-muted">{FUNDS_COPY.equityCaption}</p>
        </div>
      </dl>
      {withdrawal.heldProfitBaseUnits !== null ? (
        <p className="text-body text-ink">
          {withdrawal.profitAvailableAt === null ? (
            FUNDS_COPY.heldProfitNoTime(formatUsdcAmount(withdrawal.heldProfitBaseUnits))
          ) : (
            <>
              {FUNDS_COPY.heldProfitUntil(formatUsdcAmount(withdrawal.heldProfitBaseUnits))}{" "}
              <TimeText value={withdrawal.profitAvailableAt * 1000} displayFormat="date-time" />.
            </>
          )}
        </p>
      ) : null}
      {withdrawal.liquidationPending ? (
        <Banner tone="critical" title={FUNDS_COPY.liquidationPending} />
      ) : null}
      {withdrawal.isPartial ? (
        <p className="text-caption text-ink-muted">{FUNDS_COPY.crossMarginUnavailable}</p>
      ) : null}
    </div>
  );
}

/** Equity can fall below zero after losses; show it with an explicit sign then. */
function formatSignedUsdc(baseUnits: number): string {
  return baseUnits < 0 ? `-${formatUsdcBaseUnits(-baseUnits)}` : formatUsdcBaseUnits(baseUnits);
}
