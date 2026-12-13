// File: apps/web/src/lib/session/sign-in-flow.ts
// Purpose: the states of the wallet sign-in flow (choose wallet, connect, prepare message, review, wait for the
// wallet's signature, submit) and the functions that turn wallet and chop-api failures into the error shown to the
// user. Pure: no React and no network, so every message the flow can show is unit-tested.

import type { ChopApiFailure } from "../chop-api/chop-api-request";
import { SESSION_COPY, SIGN_IN_COPY } from "../interface-copy";
import type { WalletStepFailure } from "../wallets/solana-wallets";
import type { PreparedSignInMessage } from "./sign-in-message";

/** Where the flow was started: the Connect wallet button, or the re-sign sheet after a session ended. */
export type SignInFlowOrigin = "connect" | "resign";

export interface SignInFlowError {
  readonly title: string;
  readonly detail: string | null;
  /** Local time (Unix ms) before which a retry should not be sent, when chop-api or Imperial asked for a wait. */
  readonly retryAvailableAtMilliseconds: number | null;
  /** False when the same wallet cannot succeed (it cannot sign, or alters messages); offer another wallet only. */
  readonly canRetryWithSameWallet: boolean;
}

interface WalletChosen {
  readonly origin: SignInFlowOrigin;
  readonly walletId: string;
  readonly walletName: string;
}

interface AccountKnown extends WalletChosen {
  readonly address: string;
}

interface MessageReady extends AccountKnown {
  readonly message: PreparedSignInMessage;
}

export type SignInFlowState =
  | { readonly step: "idle" }
  | {
      readonly step: "choosing_wallet";
      readonly origin: SignInFlowOrigin;
      readonly error: SignInFlowError | null;
    }
  | ({ readonly step: "connecting" } & WalletChosen)
  | ({ readonly step: "preparing_message" } & AccountKnown)
  | ({ readonly step: "reviewing_message" } & MessageReady)
  | ({ readonly step: "awaiting_signature" } & MessageReady)
  | ({ readonly step: "submitting" } & MessageReady)
  | ({
      readonly step: "failed";
      readonly address: string | null;
      readonly error: SignInFlowError;
    } & WalletChosen);

export const IDLE_FLOW: SignInFlowState = Object.freeze({ step: "idle" });

/** True while the user must not dismiss the dialog: the wallet prompt is open or the sign-in is in flight. */
export function isFlowBusy(state: SignInFlowState): boolean {
  return (
    state.step === "connecting" ||
    state.step === "awaiting_signature" ||
    state.step === "submitting"
  );
}

/** Phrases a wallet failure. Wallet error text is shown as the wallet's own words, never as The Chop's. */
export function describeWalletFailure(failure: WalletStepFailure): SignInFlowError {
  switch (failure.kind) {
    case "declined":
      return {
        title: SIGN_IN_COPY.walletDeclined,
        detail:
          failure.walletMessage === null ? null : SIGN_IN_COPY.walletSaid(failure.walletMessage),
        retryAvailableAtMilliseconds: null,
        canRetryWithSameWallet: true,
      };
    case "no_account":
      return {
        title: SIGN_IN_COPY.walletNoAccount,
        detail: null,
        retryAvailableAtMilliseconds: null,
        canRetryWithSameWallet: true,
      };
    case "cannot_sign":
      return {
        title: SIGN_IN_COPY.walletCannotSign,
        detail: null,
        retryAvailableAtMilliseconds: null,
        canRetryWithSameWallet: false,
      };
    case "message_altered":
      return {
        title: SIGN_IN_COPY.walletAlteredMessage,
        detail: null,
        retryAvailableAtMilliseconds: null,
        canRetryWithSameWallet: false,
      };
  }
}

/**
 * Phrases a chop-api failure during sign-in. chop-api's messages are written for users (and carry Imperial's
 * refusal text verbatim where it explains the refusal), so they are shown as the detail.
 */
export function describeSignInFailure(failure: ChopApiFailure, now: number): SignInFlowError {
  const retryAvailableAtMilliseconds =
    failure.retryAfterSeconds === null ? null : now + failure.retryAfterSeconds * 1000;
  const isThrottled = failure.status === 429 || failure.code === "SIGN_IN_BUSY";
  if (isThrottled && failure.retryAfterSeconds !== null) {
    return {
      title: SESSION_COPY.signInThrottled(failure.retryAfterSeconds),
      detail: null,
      retryAvailableAtMilliseconds,
      canRetryWithSameWallet: true,
    };
  }
  return {
    title: SESSION_COPY.signInFailedTitle,
    detail: failure.message,
    retryAvailableAtMilliseconds,
    canRetryWithSameWallet: true,
  };
}

/** What the SignInStep shows for a flow state, or null when the flow is not at the message step. */
export interface SignInStepView {
  readonly walletName: string;
  readonly address: string | null;
  readonly messageText: string | null;
  readonly phase:
    "preparing_message" | "reviewing_message" | "awaiting_signature" | "submitting" | "failed";
  readonly error: SignInFlowError | null;
}

export function toSignInStepView(state: SignInFlowState): SignInStepView | null {
  switch (state.step) {
    case "idle":
    case "choosing_wallet":
    case "connecting":
      return null;
    case "failed":
      // A wallet that failed before sharing an account is shown on the wallet list instead.
      return state.address === null
        ? null
        : {
            walletName: state.walletName,
            address: state.address,
            messageText: null,
            phase: "failed",
            error: state.error,
          };
    case "preparing_message":
      return {
        walletName: state.walletName,
        address: state.address,
        messageText: null,
        phase: state.step,
        error: null,
      };
    case "reviewing_message":
    case "awaiting_signature":
    case "submitting":
      return {
        walletName: state.walletName,
        address: state.address,
        messageText: state.message.text,
        phase: state.step,
        error: null,
      };
  }
}
