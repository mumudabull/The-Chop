"use client";

// File: apps/web/src/dev/gallery/sign-in-section.tsx
// Purpose: DEVELOPMENT ONLY. Renders the T4 wallet sign-in components in their states for review and for the
// accessibility audit: the wallet list (found, connecting, none found), the sign-in step (reviewing, waiting for
// the wallet, failed), the account menu with its balance states, and the eligibility statements of the trading
// gate. Values are fixtures from dev/fixtures, not real wallets or balances.

import { AccountMenu } from "@/components/auth/account-menu";
import { EligibilityStatements } from "@/components/auth/trading-gate";
import { SignInStep, SignInStepActions } from "@/components/auth/sign-in-step";
import { WalletOptionList } from "@/components/auth/wallet-option-list";
import {
  FIXTURE_IDLE_USDC_BASE_UNITS,
  FIXTURE_RETRY_SECONDS,
  FIXTURE_SIGN_IN_MESSAGE,
  FIXTURE_WALLET_ADDRESS,
  FIXTURE_WALLET_OPTIONS,
} from "@/dev/fixtures/gallery-fixtures";
import { describeSignInFailure, describeWalletFailure } from "@/lib/session/sign-in-flow";
import { GallerySection, Specimen } from "./gallery-section";

function noOperation(): void {
  return undefined;
}

const DECLINED_ERROR = describeWalletFailure({
  kind: "declined",
  walletMessage: "User rejected the request.",
});

const THROTTLED_ERROR = describeSignInFailure(
  {
    kind: "http",
    status: 429,
    code: "RATE_LIMITED",
    message: "Too many requests",
    retryAfterSeconds: FIXTURE_RETRY_SECONDS,
  },
  0,
);

export function SignInSection() {
  return (
    <GallerySection
      anchorId="sign-in"
      title="Wallet sign-in"
      description="T4: ConnectModal wallet list, SignInStep with the exact message, AccountMenu and the eligibility statements of the trading gate (passdown 2.4 e). Fixture values only."
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Specimen title="Wallet list" note="Wallet Standard wallets found in this browser">
          <WalletOptionList wallets={FIXTURE_WALLET_OPTIONS} onChoose={noOperation} />
        </Specimen>
        <Specimen title="Wallet list, connecting" note="The chosen wallet's prompt is open">
          <WalletOptionList
            wallets={FIXTURE_WALLET_OPTIONS}
            onChoose={noOperation}
            busyWalletId="Phantom"
          />
        </Specimen>
        <Specimen title="No wallet installed">
          <WalletOptionList wallets={[]} onChoose={noOperation} />
        </Specimen>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Specimen title="Sign-in step, reviewing" note="The exact text the wallet signs">
          <SignInStep
            walletName="Phantom"
            address={FIXTURE_WALLET_ADDRESS}
            messageText={FIXTURE_SIGN_IN_MESSAGE}
            phase="reviewing_message"
            error={null}
          />
          <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <SignInStepActions
              phase="reviewing_message"
              error={null}
              onSign={noOperation}
              onRetry={noOperation}
              onUseAnotherWallet={noOperation}
            />
          </div>
        </Specimen>
        <Specimen title="Sign-in step, waiting for the wallet">
          <SignInStep
            walletName="Phantom"
            address={FIXTURE_WALLET_ADDRESS}
            messageText={FIXTURE_SIGN_IN_MESSAGE}
            phase="awaiting_signature"
            error={null}
          />
          <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <SignInStepActions
              phase="awaiting_signature"
              error={null}
              onSign={noOperation}
              onRetry={noOperation}
              onUseAnotherWallet={noOperation}
            />
          </div>
        </Specimen>
        <Specimen title="Sign-in step, failed" note="Wallet declined; throttled sign-in below">
          <SignInStep
            walletName="Phantom"
            address={FIXTURE_WALLET_ADDRESS}
            messageText={null}
            phase="failed"
            error={DECLINED_ERROR}
          />
          <SignInStepActions
            phase="failed"
            error={THROTTLED_ERROR}
            onSign={noOperation}
            onRetry={noOperation}
            onUseAnotherWallet={noOperation}
            retryWaitSeconds={FIXTURE_RETRY_SECONDS}
          />
        </Specimen>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Specimen
          title="Account menu, open"
          note="Address, idle USDC, disconnect"
          className="min-h-[26rem]"
        >
          <div className="flex justify-end">
            <AccountMenu
              address={FIXTURE_WALLET_ADDRESS}
              balances={{
                status: "loaded",
                balances: {
                  wallet: FIXTURE_WALLET_ADDRESS,
                  profiles: [{ profileIndex: 0, usdcBaseUnits: FIXTURE_IDLE_USDC_BASE_UNITS }],
                  totalIdleUsdcBaseUnits: FIXTURE_IDLE_USDC_BASE_UNITS,
                },
              }}
              onOpenChange={noOperation}
              onDisconnect={noOperation}
              initiallyOpen
            />
          </div>
        </Specimen>
        <Specimen title="Account menu, balance unavailable" className="min-h-[26rem]">
          <div className="flex justify-end">
            <AccountMenu
              address={FIXTURE_WALLET_ADDRESS}
              balances={{
                status: "failed",
                failure: {
                  kind: "network",
                  status: null,
                  code: "NETWORK_ERROR",
                  message: "The Chop's server could not be reached.",
                  retryAfterSeconds: null,
                },
              }}
              onOpenChange={noOperation}
              onDisconnect={noOperation}
              initiallyOpen
            />
          </div>
        </Specimen>
        <Specimen
          title="Trading gate statements"
          note="[Open] wording until Imperial provides it (T11)"
        >
          <EligibilityStatements onConfirm={noOperation} />
        </Specimen>
      </div>
    </GallerySection>
  );
}
