"use client";

// File: apps/web/src/components/shell/phone-top-bar.tsx
// Purpose: the gold phone top bar below 1024px (design brief section 2, TopBar): a 68px gold bar with the
// app icon (Snibbu on a white tile with a BETA tag) linking home, the DataChip pill, the USDC balance pill,
// the menu pill that opens the existing menu sheet, and the avatar. The avatar connects a wallet when
// signed out, reopens the sign-again sheet after a session ended, and opens the account sheet when signed
// in, where a green dot marks the connected wallet. The balance is read once per sign-in and again each
// time the account sheet opens; it is labelled USDC so it is never mistaken for points.

import { Coins } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { SNIBBU_ART } from "@/components/art/snibbu-art";
import { useAuth } from "@/components/auth/auth-provider";
import { joinClassNames } from "@/lib/class-names";
import { PHONE_SHELL_COPY } from "@/lib/interface-copy";
import { formatUsdcBaseUnits, formatUsdcBaseUnitsCompact } from "@/lib/number-format";
import { shortenAddress } from "@/lib/session/session-store";
import { useAccountBalances, type AccountBalancesState } from "@/lib/session/use-account-balances";
import { DataChip } from "./data-chip";
import { PhoneAccountSheet } from "./phone-account-sheet";
import { PhoneMenu } from "./phone-menu";

/** Shown in the balance pill whenever there is no balance to show. */
const NO_BALANCE_TEXT = "--";

function AppIcon() {
  return (
    <Link
      href="/"
      aria-label={PHONE_SHELL_COPY.homeLink}
      className="relative flex size-[3.25rem] shrink-0 items-center justify-center rounded-phone-pill bg-surface shadow-phone-pill"
    >
      <Image
        src={SNIBBU_ART.snibbuPfp.image}
        alt=""
        width={44}
        height={44}
        preload
        className="size-11 rounded-[0.625rem] object-cover"
      />
      <span
        aria-hidden="true"
        className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border-[1.5px] border-gold-600 bg-accent px-1.5 text-phone-tag font-black text-gold-ink uppercase"
      >
        {PHONE_SHELL_COPY.betaTag}
      </span>
    </Link>
  );
}

interface BalancePillProps {
  readonly isSignedIn: boolean;
  readonly balances: AccountBalancesState;
}

function balanceTexts(
  isSignedIn: boolean,
  balances: AccountBalancesState,
): { readonly visibleText: string; readonly accessibleText: string } {
  if (!isSignedIn) {
    return { visibleText: NO_BALANCE_TEXT, accessibleText: PHONE_SHELL_COPY.balanceSignedOut };
  }
  switch (balances.status) {
    case "loaded": {
      const baseUnits = balances.balances.totalIdleUsdcBaseUnits;
      return {
        visibleText: formatUsdcBaseUnitsCompact(baseUnits),
        accessibleText: PHONE_SHELL_COPY.balanceValue(formatUsdcBaseUnits(baseUnits)),
      };
    }
    case "failed":
      return { visibleText: NO_BALANCE_TEXT, accessibleText: PHONE_SHELL_COPY.balanceUnavailable };
    case "idle":
    case "loading":
      return { visibleText: NO_BALANCE_TEXT, accessibleText: PHONE_SHELL_COPY.balanceLoading };
  }
}

/** The USDC pill: a coin glyph, the "USDC" kicker (hidden visually under 390px) and the value. */
function BalancePill({ isSignedIn, balances }: BalancePillProps) {
  const { visibleText, accessibleText } = balanceTexts(isSignedIn, balances);
  return (
    <p
      className="flex h-11 shrink-0 items-center gap-1.5 rounded-phone-pill bg-surface pr-3 pl-2 text-ink shadow-phone-pill"
      data-testid="phone-balance-pill"
    >
      <span
        aria-hidden="true"
        className="flex size-6 items-center justify-center rounded-full border-[1.5px] border-gold-600 bg-gold-300 text-gold-ink"
      >
        <Coins className="size-3.5" strokeWidth={2.2} />
      </span>
      <span aria-hidden="true" className="flex flex-col leading-none">
        <span className="text-phone-tag font-black text-ink-muted max-[389px]:hidden">
          {PHONE_SHELL_COPY.balanceKicker}
        </span>
        <span className="text-phone-meta font-black tabular-nums">{visibleText}</span>
      </span>
      <span className="sr-only">{accessibleText}</span>
    </p>
  );
}

export interface PhoneTopBarProps {
  readonly className?: string;
}

export function PhoneTopBar({ className }: PhoneTopBarProps) {
  const { session, openConnect, reopenExpiredSheet, signOut } = useAuth();
  const signedInWallet = session.status === "signed_in" ? session.wallet : null;
  // Each new number triggers one balance read for the signed-in wallet; opening the account sheet bumps it.
  const [balanceReadNumber, setBalanceReadNumber] = useState(1);
  const balances = useAccountBalances(
    signedInWallet === null ? null : balanceReadNumber,
    signedInWallet,
  );
  // The wallet the account sheet was opened for. Tying the open state to a wallet means a sign-out while the
  // sheet is open can never leave it set to reopen for the next wallet.
  const [accountSheetWallet, setAccountSheetWallet] = useState<string | null>(null);
  const isAccountSheetOpen = signedInWallet !== null && accountSheetWallet === signedInWallet;

  const avatarLabel =
    session.status === "signed_in"
      ? PHONE_SHELL_COPY.avatarAccount(shortenAddress(session.wallet))
      : session.status === "expired"
        ? PHONE_SHELL_COPY.avatarSignInAgain
        : PHONE_SHELL_COPY.avatarConnect;

  const handleAvatarPress = (): void => {
    switch (session.status) {
      case "signed_out":
        openConnect();
        return;
      case "expired":
        reopenExpiredSheet();
        return;
      case "signed_in":
        setBalanceReadNumber((previousNumber) => previousNumber + 1);
        setAccountSheetWallet(session.wallet);
        return;
    }
  };

  return (
    <div className={joinClassNames("phone-gold-bar border-b border-gold-line", className)}>
      {/* Content matches the phone layout's 560px column, so tablets see the bar aligned with the cards. */}
      <div className="mx-auto flex h-[4.25rem] w-full max-w-[35rem] items-center gap-2 px-4 max-[389px]:gap-1.5 max-[389px]:px-3">
        <AppIcon />
        <DataChip variant="pill" />
        <div className="ml-auto flex items-center gap-2 max-[389px]:gap-1.5">
          <BalancePill isSignedIn={signedInWallet !== null} balances={balances} />
          <PhoneMenu />
          <button
            type="button"
            aria-label={avatarLabel}
            aria-haspopup="dialog"
            data-testid="phone-avatar-button"
            onClick={handleAvatarPress}
            className="relative size-12 shrink-0 rounded-full border-[2.5px] border-gold-line bg-surface shadow-phone-pill"
          >
            <Image
              src={SNIBBU_ART.snibbuPfp.image}
              alt=""
              width={43}
              height={43}
              className="size-full rounded-full object-cover"
            />
            {signedInWallet !== null ? (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-gold-line bg-gold-online"
              />
            ) : null}
          </button>
        </div>
        {signedInWallet !== null ? (
          <PhoneAccountSheet
            key={signedInWallet}
            isOpen={isAccountSheetOpen}
            onOpenChange={(nextIsOpen) => {
              setAccountSheetWallet(nextIsOpen ? signedInWallet : null);
            }}
            address={signedInWallet}
            balances={balances}
            onDisconnect={signOut}
          />
        ) : null}
      </div>
    </div>
  );
}
