"use client";

// File: apps/web/src/components/auth/session-expired-sheet.tsx
// Purpose: the non-destructive re-sign sheet (passdown 2.4 e and 2.6 Session row). When the session reaches its
// expiry or chop-api reports it refused, this bottom sheet opens over the page without touching anything else on
// it, so an order draft or any other form keeps its values. "Sign again" shows the new message in the same sheet;
// "Not now" closes it and leaves the account control offering "Sign in again".

import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/dialog";
import { SESSION_COPY } from "@/lib/interface-copy";
import { isFlowBusy, toSignInStepView } from "@/lib/session/sign-in-flow";
import { useAuth } from "./auth-provider";
import { SignInStep, SignInStepActions, useRetryCountdown } from "./sign-in-step";

export function SessionExpiredSheet() {
  const {
    session,
    flow,
    isExpiredSheetOpen,
    dismissExpiredSheet,
    signAgain,
    signMessage,
    retry,
    showWalletList,
  } = useAuth();
  const isResigning = flow.step !== "idle" && flow.origin === "resign";
  const stepView = isResigning ? toSignInStepView(flow) : null;
  const retryWaitSeconds = useRetryCountdown(stepView?.error ?? null);
  const body =
    session.status === "expired" && session.reason === "rejected"
      ? SESSION_COPY.rejectedBody
      : SESSION_COPY.expiredBody;

  return (
    <BottomSheet
      isOpen={isExpiredSheetOpen}
      onOpenChange={(nextIsOpen) => {
        if (!nextIsOpen) {
          dismissExpiredSheet();
        }
      }}
      isDismissible={!isFlowBusy(flow)}
      title={SESSION_COPY.expiredTitle}
      description={body}
      footer={
        stepView !== null ? (
          <SignInStepActions
            phase={stepView.phase}
            error={stepView.error}
            onSign={signMessage}
            onRetry={retry}
            onUseAnotherWallet={showWalletList}
            retryWaitSeconds={retryWaitSeconds}
          />
        ) : (
          <>
            <Button variant="secondary" onClick={dismissExpiredSheet}>
              {SESSION_COPY.notNow}
            </Button>
            <Button leadingIcon={RotateCw} onClick={signAgain}>
              {SESSION_COPY.signAgain}
            </Button>
          </>
        )
      }
    >
      <div className="mx-auto w-full max-w-lg">
        {stepView !== null ? (
          <SignInStep {...stepView} />
        ) : session.status === "expired" ? (
          <p className="text-body text-ink-muted">{session.wallet}</p>
        ) : null}
      </div>
    </BottomSheet>
  );
}
