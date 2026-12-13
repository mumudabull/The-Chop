"use client";

// File: apps/web/src/components/auth/connect-modal.tsx
// Purpose: the ConnectModal (passdown 2.4 e, steps 2 and 3). First it lists the Wallet Standard wallets in this
// browser with the line "The Chop never asks for your private key or seed phrase."; once a wallet shares an
// account it shows the SignInStep with the exact message to sign. It cannot be dismissed while the wallet prompt
// is open or the sign-in is in flight.

import { Lock } from "lucide-react";
import { Banner } from "@/components/ui/banner";
import { Dialog } from "@/components/ui/dialog";
import { SIGN_IN_COPY } from "@/lib/interface-copy";
import { isFlowBusy, toSignInStepView } from "@/lib/session/sign-in-flow";
import { useAuth } from "./auth-provider";
import { SignInStep, SignInStepActions, useRetryCountdown } from "./sign-in-step";
import { WalletOptionList } from "./wallet-option-list";

export function ConnectModal() {
  const { flow, wallets, chooseWallet, signMessage, retry, showWalletList, cancelFlow } = useAuth();
  const isOpen = flow.step !== "idle" && flow.origin === "connect";
  const stepView = isOpen ? toSignInStepView(flow) : null;
  const retryWaitSeconds = useRetryCountdown(stepView?.error ?? null);
  // A failure before the wallet shared an account (declined, no account) is shown above the wallet list.
  const walletListError =
    flow.step === "failed" && stepView === null
      ? flow.error
      : flow.step === "choosing_wallet"
        ? flow.error
        : null;

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(nextIsOpen) => {
        if (!nextIsOpen) {
          cancelFlow();
        }
      }}
      isDismissible={!isFlowBusy(flow)}
      title={stepView === null ? SIGN_IN_COPY.connectTitle : SIGN_IN_COPY.signInTitle}
      description={
        stepView === null ? SIGN_IN_COPY.connectDescription : SIGN_IN_COPY.signInDescription
      }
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
        ) : undefined
      }
    >
      {!isOpen ? null : stepView !== null ? (
        <SignInStep {...stepView} />
      ) : (
        <div className="flex flex-col gap-4">
          {walletListError !== null ? (
            <Banner tone="critical" title={walletListError.title} isLiveAnnouncement>
              {walletListError.detail}
            </Banner>
          ) : null}
          <WalletOptionList
            wallets={wallets}
            onChoose={chooseWallet}
            busyWalletId={flow.step === "connecting" ? flow.walletId : null}
          />
          <p className="flex items-start gap-2 text-body text-ink">
            <Lock
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-accent"
              strokeWidth={1.75}
            />
            <span>{SIGN_IN_COPY.privateKeyNotice}</span>
          </p>
        </div>
      )}
    </Dialog>
  );
}
