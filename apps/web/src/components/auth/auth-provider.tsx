"use client";

// File: apps/web/src/components/auth/auth-provider.tsx
// Purpose: wires wallet sign-in into the app (T4). Holds the sign-in flow state, the chosen wallet and account,
// and exposes actions (open connect, choose wallet, sign, re-sign, sign out) through context, so any button
// (TopNav, "Connect wallet to trade", empty states) can start the flow. Renders the ConnectModal and the
// SessionExpiredSheet once for the whole app. It also hands the connected wallet to the deposit and withdraw flow
// (T5), which needs the wallet to sign a transaction. The JWT never passes through here: sign-in writes it straight
// into the memory session store, and components only see the store's JWT-free snapshot.

import type { WalletAccount } from "@wallet-standard/base";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { completeSignIn, revokeSession } from "@/lib/session/session-api";
import { sessionStore, type SessionSnapshot } from "@/lib/session/session-store";
import {
  IDLE_FLOW,
  describeSignInFailure,
  describeWalletFailure,
  type SignInFlowOrigin,
  type SignInFlowState,
} from "@/lib/session/sign-in-flow";
import { prepareSignInMessage } from "@/lib/session/sign-in-message";
import {
  connectWallet,
  disconnectWallet,
  signInWalletRegistry,
  signTextWithWallet,
  watchWalletAccounts,
  type SignInWallet,
} from "@/lib/wallets/solana-wallets";
import { ConnectModal } from "./connect-modal";
import { SessionExpiredSheet } from "./session-expired-sheet";

export interface AuthContextValue {
  readonly session: SessionSnapshot;
  readonly flow: SignInFlowState;
  readonly wallets: readonly SignInWallet[];
  /** Opens the connect modal at the wallet list. */
  readonly openConnect: () => void;
  readonly chooseWallet: (walletId: string) => void;
  /** Asks the wallet to sign the message on screen. */
  readonly signMessage: () => void;
  /** Retries the failed step with the same wallet (fresh message). */
  readonly retry: () => void;
  readonly showWalletList: () => void;
  /** Closes the flow if nothing is in flight. */
  readonly cancelFlow: () => void;
  /** From the expired sheet: sign again with the same wallet, or fall back to the wallet list. */
  readonly signAgain: () => void;
  readonly isExpiredSheetOpen: boolean;
  readonly dismissExpiredSheet: () => void;
  readonly reopenExpiredSheet: () => void;
  readonly signOut: () => void;
  /**
   * The connected wallet and account behind the current session, for signing a deposit or withdraw transaction
   * (T5). Null when signed out, or when the wallet connection no longer matches the session's wallet.
   */
  readonly readSigningWallet: () => SigningWallet | null;
}

/** A wallet connection that can sign for the signed-in session. Live objects owned by the wallet extension. */
export interface SigningWallet {
  readonly signInWallet: SignInWallet;
  readonly account: WalletAccount;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Access to sign-in state and actions. Must be used under AuthProvider. */
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === null) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return value;
}

/** The memory session snapshot (never the JWT). Usable anywhere, with or without AuthProvider. */
export function useSessionSnapshot(): SessionSnapshot {
  return useSyncExternalStore(
    sessionStore.subscribe,
    sessionStore.getSnapshot,
    sessionStore.getServerSnapshot,
  );
}

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const session = useSessionSnapshot();
  const wallets = useSyncExternalStore(
    signInWalletRegistry.subscribe,
    signInWalletRegistry.getSnapshot,
    signInWalletRegistry.getServerSnapshot,
  );
  const [flow, setFlow] = useState<SignInFlowState>(IDLE_FLOW);
  const [isExpiredSheetDismissed, setIsExpiredSheetDismissed] = useState(false);

  // The wallet and account in use are live objects owned by the wallet extension, so they live in refs, not state.
  const walletRef = useRef<SignInWallet | null>(null);
  const accountRef = useRef<WalletAccount | null>(null);
  // Every started or cancelled flow bumps the generation; async steps from an older generation are ignored.
  const generationRef = useRef(0);

  const nextGeneration = useCallback((): number => {
    generationRef.current += 1;
    return generationRef.current;
  }, []);

  /** Fetches a fresh nonce and shows the message for review. */
  const prepareMessage = useCallback(
    async (origin: SignInFlowOrigin, generation: number): Promise<void> => {
      const signInWallet = walletRef.current;
      const account = accountRef.current;
      if (signInWallet === null || account === null) {
        return;
      }
      const chosen = { origin, walletId: signInWallet.id, walletName: signInWallet.name };
      setFlow({ step: "preparing_message", ...chosen, address: account.address });
      const prepared = await prepareSignInMessage(account.address);
      if (generation !== generationRef.current) {
        return;
      }
      if (!prepared.ok) {
        setFlow({
          step: "failed",
          ...chosen,
          address: account.address,
          error: describeSignInFailure(prepared.failure, Date.now()),
        });
        return;
      }
      setFlow({
        step: "reviewing_message",
        ...chosen,
        address: account.address,
        message: prepared.data,
      });
    },
    [],
  );

  const connectAndPrepare = useCallback(
    async (signInWallet: SignInWallet, origin: SignInFlowOrigin): Promise<void> => {
      const generation = nextGeneration();
      const chosen = { origin, walletId: signInWallet.id, walletName: signInWallet.name };
      setFlow({ step: "connecting", ...chosen });
      const connected = await connectWallet(signInWallet);
      if (generation !== generationRef.current) {
        return;
      }
      if (!connected.ok) {
        setFlow({
          step: "failed",
          ...chosen,
          address: null,
          error: describeWalletFailure(connected.failure),
        });
        return;
      }
      walletRef.current = signInWallet;
      accountRef.current = connected.value;
      await prepareMessage(origin, generation);
    },
    [nextGeneration, prepareMessage],
  );

  const openConnect = useCallback((): void => {
    nextGeneration();
    setFlow({ step: "choosing_wallet", origin: "connect", error: null });
  }, [nextGeneration]);

  const chooseWallet = useCallback(
    (walletId: string): void => {
      const signInWallet = wallets.find((candidate) => candidate.id === walletId);
      if (signInWallet !== undefined) {
        void connectAndPrepare(signInWallet, flow.step === "idle" ? "connect" : flow.origin);
      }
    },
    [wallets, connectAndPrepare, flow],
  );

  const submitSignature = useCallback(
    async (state: Extract<SignInFlowState, { step: "reviewing_message" }>): Promise<void> => {
      const signInWallet = walletRef.current;
      const account = accountRef.current;
      if (signInWallet === null || account === null) {
        return;
      }
      const generation = nextGeneration();
      const ready = {
        origin: state.origin,
        walletId: state.walletId,
        walletName: state.walletName,
        address: state.address,
        message: state.message,
      };
      setFlow({ ...ready, step: "awaiting_signature" });

      const signed = await signTextWithWallet(signInWallet, account, state.message.text);
      if (generation !== generationRef.current) {
        return;
      }
      if (!signed.ok) {
        setFlow({ ...ready, step: "failed", error: describeWalletFailure(signed.failure) });
        return;
      }

      setFlow({ ...ready, step: "submitting" });
      const result = await completeSignIn({
        wallet: account.address,
        message: state.message.text,
        signature: signed.value,
      });
      if (generation !== generationRef.current) {
        return;
      }
      if (!result.ok) {
        setFlow({
          ...ready,
          step: "failed",
          error: describeSignInFailure(result.failure, Date.now()),
        });
        return;
      }
      setIsExpiredSheetDismissed(false);
      setFlow(IDLE_FLOW);
    },
    [nextGeneration],
  );

  const signMessage = useCallback((): void => {
    if (flow.step === "reviewing_message") {
      void submitSignature(flow);
    }
  }, [flow, submitSignature]);

  const retry = useCallback((): void => {
    if (flow.step !== "failed") {
      return;
    }
    const signInWallet =
      wallets.find((candidate) => candidate.id === flow.walletId) ?? walletRef.current;
    if (signInWallet === null) {
      setFlow({ step: "choosing_wallet", origin: flow.origin, error: null });
      return;
    }
    if (accountRef.current !== null && walletRef.current?.id === signInWallet.id) {
      // The wallet is already connected: only the message (single-use nonce) needs replacing.
      void prepareMessage(flow.origin, nextGeneration());
      return;
    }
    void connectAndPrepare(signInWallet, flow.origin);
  }, [flow, wallets, prepareMessage, nextGeneration, connectAndPrepare]);

  const showWalletList = useCallback((): void => {
    nextGeneration();
    const origin = flow.step === "idle" ? "connect" : flow.origin;
    if (origin === "resign") {
      // Choosing a different wallet ends the expired session: it belonged to the old wallet.
      sessionStore.clear();
    }
    setFlow({ step: "choosing_wallet", origin: "connect", error: null });
  }, [flow, nextGeneration]);

  const cancelFlow = useCallback((): void => {
    if (
      flow.step === "connecting" ||
      flow.step === "awaiting_signature" ||
      flow.step === "submitting"
    ) {
      return;
    }
    nextGeneration();
    setFlow(IDLE_FLOW);
  }, [flow, nextGeneration]);

  const signOut = useCallback((): void => {
    nextGeneration();
    // Forget the session first, so the user is signed out in this tab whatever happens next.
    const held = sessionStore.clear();
    if (held !== null) {
      void revokeSession(held);
    }
    const signInWallet = walletRef.current;
    walletRef.current = null;
    accountRef.current = null;
    if (signInWallet !== null) {
      void disconnectWallet(signInWallet);
    }
    setFlow(IDLE_FLOW);
  }, [nextGeneration]);

  const signAgain = useCallback((): void => {
    if (session.status !== "expired") {
      return;
    }
    if (walletRef.current !== null && accountRef.current?.address === session.wallet) {
      void prepareMessage("resign", nextGeneration());
      return;
    }
    // The wallet connection did not survive (for example the extension restarted): start from the wallet list.
    sessionStore.clear();
    nextGeneration();
    setFlow({ step: "choosing_wallet", origin: "connect", error: null });
  }, [session, prepareMessage, nextGeneration]);

  // While a message waits for review, replace it before its nonce gets too old for Imperial.
  useEffect(() => {
    if (flow.step !== "reviewing_message") {
      return;
    }
    const origin = flow.origin;
    const delay = Math.max(0, flow.message.refreshAtMilliseconds - Date.now());
    const timer = setTimeout(() => {
      void prepareMessage(origin, nextGeneration());
    }, delay);
    return () => {
      clearTimeout(timer);
    };
  }, [flow, prepareMessage, nextGeneration]);

  // Browsers throttle timers in background tabs, so check expiry whenever the tab comes back.
  useEffect(() => {
    const check = (): void => {
      sessionStore.checkExpiry();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  // A reload or a closed tab ends the session (the JWT lives only in this page's memory). Imperial's JWTs last 30
  // days, so the session is also revoked at Imperial on the way out, leaving no usable token behind. A page kept
  // in the back-forward cache (persisted) is not ending, so its session is left alone.
  useEffect(() => {
    const handlePageHide = (event: PageTransitionEvent): void => {
      if (event.persisted) {
        return;
      }
      const held = sessionStore.clear();
      if (held !== null) {
        void revokeSession(held, { keepalive: true });
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  // If the user switches or removes the signed-in account in the wallet, end the session: it belongs to that account.
  const signedInWallet = session.status === "signed_in" ? session.wallet : null;
  useEffect(() => {
    const signInWallet = walletRef.current;
    if (signedInWallet === null || signInWallet === null) {
      return;
    }
    return watchWalletAccounts(signInWallet, (addresses) => {
      if (!addresses.includes(signedInWallet)) {
        signOut();
      }
    });
  }, [signedInWallet, signOut]);

  const readSigningWallet = useCallback((): SigningWallet | null => {
    const snapshot = sessionStore.getSnapshot();
    const signInWallet = walletRef.current;
    const account = accountRef.current;
    if (
      snapshot.status !== "signed_in" ||
      signInWallet === null ||
      account?.address !== snapshot.wallet
    ) {
      return null;
    }
    return { signInWallet, account };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      flow,
      wallets,
      openConnect,
      chooseWallet,
      signMessage,
      retry,
      showWalletList,
      cancelFlow,
      signAgain,
      isExpiredSheetOpen:
        session.status === "expired" &&
        !isExpiredSheetDismissed &&
        !(flow.step !== "idle" && flow.origin === "connect"),
      dismissExpiredSheet: () => {
        nextGeneration();
        setFlow(IDLE_FLOW);
        setIsExpiredSheetDismissed(true);
      },
      reopenExpiredSheet: () => {
        setIsExpiredSheetDismissed(false);
      },
      signOut,
      readSigningWallet,
    }),
    [
      session,
      flow,
      wallets,
      openConnect,
      chooseWallet,
      signMessage,
      retry,
      showWalletList,
      cancelFlow,
      signAgain,
      isExpiredSheetDismissed,
      nextGeneration,
      signOut,
      readSigningWallet,
    ],
  );

  return (
    <AuthContext value={value}>
      {children}
      <ConnectModal />
      <SessionExpiredSheet />
    </AuthContext>
  );
}
