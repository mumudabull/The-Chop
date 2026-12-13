"use client";

// File: apps/web/src/components/auth/sign-in-step.tsx
// Purpose: the sign-in step (passdown 2.4 e, step 3): shows the exact plain-text message the wallet will sign in a
// monospace block, the line "This is a message, not a transaction. It costs nothing.", which wallet and address
// are signing, and any failure. Pure presentation shared by the ConnectModal and the SessionExpiredSheet; the
// actions live in SignInStepActions so each surface can place them in its footer.

import { LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { SIGN_IN_COPY } from "@/lib/interface-copy";
import { shortenAddress } from "@/lib/session/session-store";
import type { SignInFlowError, SignInStepView } from "@/lib/session/sign-in-flow";

export type SignInStepPhase = SignInStepView["phase"];

export type SignInStepProps = SignInStepView;

export function SignInStep({ walletName, address, messageText, phase, error }: SignInStepProps) {
  const messageLabelId = useId();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-ink-muted">
        {walletName}
        {address !== null ? (
          <>
            {" · "}
            <span className="text-ink" title={address}>
              {shortenAddress(address)}
            </span>
          </>
        ) : null}
      </p>

      {error !== null ? (
        <Banner tone="critical" title={error.title} isLiveAnnouncement>
          {error.detail}
        </Banner>
      ) : null}

      <div className="flex flex-col gap-2">
        <p className="text-caption font-medium text-ink-muted" id={messageLabelId}>
          {SIGN_IN_COPY.messageLabel}
        </p>
        {messageText !== null ? (
          <pre
            aria-labelledby={messageLabelId}
            data-testid="sign-in-message"
            className="overflow-x-auto rounded-input border border-hairline bg-canvas px-3 py-2 font-mono text-table break-all whitespace-pre-wrap text-ink"
          >
            {messageText}
          </pre>
        ) : (
          <p className="flex items-center gap-2 rounded-input border border-hairline bg-canvas px-3 py-2 text-body text-ink-muted">
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            {phase === "failed" ? SIGN_IN_COPY.tryAgain : SIGN_IN_COPY.preparingMessage}
          </p>
        )}
        <p className="flex items-start gap-2 text-body text-ink">
          <ShieldCheck
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-accent"
            strokeWidth={1.75}
          />
          <span>{SIGN_IN_COPY.messageNotTransaction}</span>
        </p>
        <p className="text-caption text-ink-muted">{SIGN_IN_COPY.sessionScope}</p>
      </div>
    </div>
  );
}

export interface SignInStepActionsProps {
  readonly phase: SignInStepPhase;
  readonly error: SignInFlowError | null;
  readonly onSign: () => void;
  readonly onRetry: () => void;
  readonly onUseAnotherWallet: () => void;
  /** Ticking seconds left before a retry is allowed, when the server asked for a wait. */
  readonly retryWaitSeconds?: number;
}

export function SignInStepActions({
  phase,
  error,
  onSign,
  onRetry,
  onUseAnotherWallet,
  retryWaitSeconds = 0,
}: SignInStepActionsProps) {
  const isBusy = phase === "awaiting_signature" || phase === "submitting";
  return (
    <>
      <Button variant="secondary" disabled={isBusy} onClick={onUseAnotherWallet}>
        {SIGN_IN_COPY.useAnotherWallet}
      </Button>
      {phase === "failed" ? (
        error?.canRetryWithSameWallet !== false ? (
          <Button disabled={retryWaitSeconds > 0} onClick={onRetry}>
            {retryWaitSeconds > 0
              ? `${SIGN_IN_COPY.tryAgain} (${String(retryWaitSeconds)}s)`
              : SIGN_IN_COPY.tryAgain}
          </Button>
        ) : null
      ) : (
        <Button
          isLoading={isBusy || phase === "preparing_message"}
          loadingLabel={
            phase === "awaiting_signature"
              ? SIGN_IN_COPY.waitingForSignature
              : phase === "submitting"
                ? SIGN_IN_COPY.signingIn
                : SIGN_IN_COPY.preparingMessage
          }
          onClick={onSign}
        >
          {SIGN_IN_COPY.signMessage}
        </Button>
      )}
    </>
  );
}

/**
 * Whole seconds left before a retry is allowed after a throttled sign-in, counting down once a second. Zero when
 * no wait applies.
 */
export function useRetryCountdown(error: SignInFlowError | null): number {
  const retryAvailableAt = error?.retryAvailableAtMilliseconds ?? null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (retryAvailableAt === null) {
      return;
    }
    const interval = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAvailableAt) {
        clearInterval(interval);
      }
    }, 250);
    return () => {
      clearInterval(interval);
    };
  }, [retryAvailableAt]);

  return retryAvailableAt === null ? 0 : Math.max(0, Math.ceil((retryAvailableAt - now) / 1000));
}
