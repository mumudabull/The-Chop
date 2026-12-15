"use client";

// File: apps/web/src/components/funds/transfer-progress.tsx
// Purpose: what the DepositWithdrawDialog shows in place of the form once a transfer starts (T5; UX/UI spec v1
// section 3.4, item 3): the steps (preparing, confirm in your wallet, submitting to Solana, waiting for
// confirmation) with the current one marked, the result line with an explorer link, and failure states with the
// verbatim reason and, once the transaction reached Solana, its signature and explorer link. Presentation only.

import {
  CircleCheck,
  CircleDashed,
  CircleX,
  ExternalLink,
  LoaderCircle,
  type LucideIcon,
} from "lucide-react";
import { Banner } from "@/components/ui/banner";
import { CopyButton } from "@/components/ui/copy-button";
import { joinClassNames } from "@/lib/class-names";
import {
  explorerTransactionUrl,
  type TransferFlowState,
  type TransferRequest,
  type TransferStep,
} from "@/lib/funds/transfer-flow";
import { formatUsdcAmount } from "@/lib/funds/usdc-amount";
import { FUNDS_COPY, SHELL_COPY } from "@/lib/interface-copy";

export interface TransferProgressProps {
  /** Any state except editing. */
  readonly state: Exclude<TransferFlowState, { phase: "editing" }>;
}

const STEP_ORDER: readonly TransferStep[] = [
  "preparing",
  "awaiting_signature",
  "submitting",
  "confirming",
];

type StepStatus = "done" | "current" | "failed" | "upcoming";

const STEP_ICONS: Readonly<Record<StepStatus, LucideIcon>> = {
  done: CircleCheck,
  current: LoaderCircle,
  failed: CircleX,
  upcoming: CircleDashed,
};

function stepLabel(step: TransferStep): string {
  switch (step) {
    case "preparing":
      return FUNDS_COPY.stepPreparing;
    case "awaiting_signature":
      return FUNDS_COPY.stepConfirmInWallet;
    case "submitting":
      return FUNDS_COPY.stepSubmitting;
    case "confirming":
      return FUNDS_COPY.stepConfirming;
  }
}

function statusOfStep(step: TransferStep, state: TransferProgressProps["state"]): StepStatus {
  const index = STEP_ORDER.indexOf(step);
  switch (state.phase) {
    case "succeeded":
      return "done";
    case "in_progress": {
      const currentIndex = STEP_ORDER.indexOf(state.step);
      return index < currentIndex ? "done" : index === currentIndex ? "current" : "upcoming";
    }
    case "failed": {
      const failedIndex = STEP_ORDER.indexOf(state.failedStep);
      return index < failedIndex ? "done" : index === failedIndex ? "failed" : "upcoming";
    }
  }
}

/** "Deposited 250.00 USDC to profile 0" or "Withdrew 250.00 USDC from profile 0". */
export function describeResult(request: TransferRequest): string {
  const amountText = formatUsdcAmount(request.amountBaseUnits);
  return request.mode === "deposit"
    ? FUNDS_COPY.deposited(amountText, request.profileIndex)
    : FUNDS_COPY.withdrew(amountText, request.profileIndex);
}

export function TransferProgress({ state }: TransferProgressProps) {
  const walletName = state.phase === "in_progress" ? state.walletName : null;
  const signature =
    state.phase === "succeeded"
      ? state.signature
      : state.phase === "in_progress"
        ? state.signature
        : state.failure.signature;

  return (
    <div className="flex flex-col gap-4" data-testid="transfer-progress">
      <ol aria-label={FUNDS_COPY.stepsLabel} className="flex flex-col gap-3">
        {STEP_ORDER.map((step) => {
          const status = statusOfStep(step, state);
          const StepIcon = STEP_ICONS[status];
          return (
            <li
              key={step}
              aria-current={status === "current" ? "step" : undefined}
              className="flex items-start gap-3"
            >
              <StepIcon
                aria-hidden="true"
                strokeWidth={1.75}
                className={joinClassNames(
                  "mt-0.5 size-5 shrink-0",
                  status === "current" && "text-accent motion-safe:animate-spin",
                  status === "done" && "text-ink",
                  status === "failed" && "text-ink",
                  status === "upcoming" && "text-ink-muted",
                )}
              />
              <div className="flex flex-col gap-0.5">
                <span
                  className={joinClassNames(
                    "text-body",
                    status === "upcoming" ? "text-ink-muted" : "text-ink",
                    status === "current" && "font-medium",
                  )}
                >
                  {stepLabel(step)}
                </span>
                {step === "awaiting_signature" && status === "current" && walletName !== null ? (
                  <span className="text-caption text-ink-muted">
                    {FUNDS_COPY.stepWaitingForSignature(walletName)}
                  </span>
                ) : null}
                {step === "confirming" &&
                status === "current" &&
                state.phase === "in_progress" &&
                state.outcomeUnknown ? (
                  <span className="text-caption text-ink-muted">
                    {FUNDS_COPY.outcomeUnknownDetail}
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {state.phase === "succeeded" ? (
        <p role="status" className="text-heading text-ink" data-testid="transfer-result">
          {describeResult(state.request)}
        </p>
      ) : null}

      {state.phase === "failed" ? (
        <Banner tone="critical" title={state.failure.title} isLiveAnnouncement>
          {state.failure.detail}
        </Banner>
      ) : null}

      {signature !== null ? <SignatureLink signature={signature} /> : null}
    </div>
  );
}

function SignatureLink({ signature }: { readonly signature: string }) {
  return (
    <div className="flex flex-col gap-2 border-t border-hairline pt-3">
      <p className="text-caption text-ink-muted">{FUNDS_COPY.signatureLabel}</p>
      <p className="font-mono text-table break-all text-ink" data-testid="transfer-signature">
        {signature}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={explorerTransactionUrl(signature)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-body text-accent underline-offset-4 hover:underline md:min-h-8"
        >
          {FUNDS_COPY.viewOnExplorer}
          <ExternalLink aria-hidden="true" className="size-4" strokeWidth={1.75} />
          <span className="sr-only">{SHELL_COPY.opensInNewTab}</span>
        </a>
        <CopyButton value={signature} label={FUNDS_COPY.signatureLabel} />
      </div>
    </div>
  );
}
