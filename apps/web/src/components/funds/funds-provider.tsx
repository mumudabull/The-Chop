"use client";

// File: apps/web/src/components/funds/funds-provider.tsx
// Purpose: app-wide state for deposit and withdraw (T5): the selected profile (0 to 5) shared by the header balance
// and the dialog, the header's idle USDC (read on sign-in, every 30 seconds while the tab is visible, and after a
// transfer confirms), whether the DepositWithdrawDialog is open and on which tab, and the transfer runner, which
// lives here so a confirmation keeps being followed if the dialog is closed. Renders the dialog once for the app.
// Must render under AuthProvider.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { TransferMode } from "@/lib/funds/funds-api";
import { useAccountBalances, type AccountBalancesState } from "@/lib/session/use-account-balances";
import { useAuth } from "@/components/auth/auth-provider";
import { DepositWithdrawDialog } from "./deposit-withdraw-dialog";
import { useTransferRunner, type TransferRunner } from "./use-transfer-runner";

/** How often the header balance is read again while the tab is visible. */
export const HEADER_BALANCE_REFRESH_MILLISECONDS = 30_000;

export interface FundsContextValue {
  readonly selectedProfileIndex: number;
  readonly selectProfile: (profileIndex: number) => void;
  /** Idle USDC per profile for the header, read with the session. */
  readonly headerBalances: AccountBalancesState;
  readonly isDialogOpen: boolean;
  readonly dialogMode: TransferMode;
  readonly openDialog: (mode: TransferMode) => void;
  readonly closeDialog: () => void;
  readonly setDialogMode: (mode: TransferMode) => void;
  /** Bumped after a transfer confirms; the dialog reads its overview again when it changes. */
  readonly refreshNumber: number;
  readonly runner: TransferRunner;
}

const FundsContext = createContext<FundsContextValue | null>(null);

export function useFunds(): FundsContextValue {
  const value = useContext(FundsContext);
  if (value === null) {
    throw new Error("useFunds must be used inside FundsProvider");
  }
  return value;
}

export function FundsProvider({ children }: { readonly children: ReactNode }) {
  const { session, readSigningWallet } = useAuth();
  const signedInWallet = session.status === "signed_in" ? session.wallet : null;

  const [selectedProfileIndex, setSelectedProfileIndex] = useState(0);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<TransferMode>("deposit");
  const [refreshNumber, setRefreshNumber] = useState(0);
  const [balanceReadNumber, setBalanceReadNumber] = useState(0);

  const latestHeaderBalances = useAccountBalances(
    signedInWallet === null ? null : balanceReadNumber,
    signedInWallet,
  );

  // Keep showing the last balance for this wallet while a timed re-read is in flight, so the header does not
  // blank to a skeleton every 30 seconds. Stored during render (React's "adjust state on prop change" pattern).
  const [lastLoadedBalances, setLastLoadedBalances] = useState<{
    readonly wallet: string;
    readonly state: AccountBalancesState;
  } | null>(null);
  if (
    signedInWallet !== null &&
    latestHeaderBalances.status === "loaded" &&
    lastLoadedBalances?.state !== latestHeaderBalances
  ) {
    setLastLoadedBalances({ wallet: signedInWallet, state: latestHeaderBalances });
  }
  const headerBalances =
    latestHeaderBalances.status === "loading" && lastLoadedBalances?.wallet === signedInWallet
      ? lastLoadedBalances.state
      : latestHeaderBalances;

  // Re-read the header balance on a timer while the tab is visible, and as soon as it becomes visible again.
  useEffect(() => {
    if (signedInWallet === null) {
      return;
    }
    const readAgain = (): void => {
      if (document.visibilityState === "visible") {
        setBalanceReadNumber((current) => current + 1);
      }
    };
    const timer = setInterval(readAgain, HEADER_BALANCE_REFRESH_MILLISECONDS);
    document.addEventListener("visibilitychange", readAgain);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", readAgain);
    };
  }, [signedInWallet]);

  const onConfirmed = useCallback((): void => {
    setBalanceReadNumber((current) => current + 1);
    setRefreshNumber((current) => current + 1);
  }, []);

  const runner = useTransferRunner({ readSigningWallet, onConfirmed });
  const { reset: resetRunner, abandon: abandonRun } = runner;

  // A different wallet (or signing out) starts from a clean form on profile 0, with the dialog closed.
  const [previousWallet, setPreviousWallet] = useState(signedInWallet);
  if (previousWallet !== signedInWallet) {
    setPreviousWallet(signedInWallet);
    setSelectedProfileIndex(0);
    setIsDialogOpen(false);
  }
  useEffect(() => {
    abandonRun();
  }, [signedInWallet, abandonRun]);

  const openDialog = useCallback((mode: TransferMode): void => {
    setDialogMode(mode);
    setIsDialogOpen(true);
  }, []);

  const closeDialog = useCallback((): void => {
    setIsDialogOpen(false);
    // A finished or failed transfer is cleared on close; one still confirming keeps being followed.
    if (runner.state.phase === "succeeded" || runner.state.phase === "failed") {
      resetRunner();
    }
  }, [runner.state.phase, resetRunner]);

  const value = useMemo<FundsContextValue>(
    () => ({
      selectedProfileIndex,
      selectProfile: setSelectedProfileIndex,
      headerBalances,
      isDialogOpen,
      dialogMode,
      openDialog,
      closeDialog,
      setDialogMode,
      refreshNumber,
      runner,
    }),
    [
      selectedProfileIndex,
      headerBalances,
      isDialogOpen,
      dialogMode,
      openDialog,
      closeDialog,
      refreshNumber,
      runner,
    ],
  );

  return (
    <FundsContext value={value}>
      {children}
      {signedInWallet === null ? null : <DepositWithdrawDialog wallet={signedInWallet} />}
    </FundsContext>
  );
}
