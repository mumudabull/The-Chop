// File: apps/web/src/lib/session/sign-in-flow.test.ts
// Purpose: checks what the sign-in flow shows for each wallet and chop-api failure, and which flow states show
// the message step.

import { describe, expect, it } from "vitest";
import { SESSION_COPY, SIGN_IN_COPY } from "../interface-copy";
import {
  describeSignInFailure,
  describeWalletFailure,
  isFlowBusy,
  toSignInStepView,
  type SignInFlowState,
} from "./sign-in-flow";

const NOW = 1_765_634_400_000;
const MESSAGE = {
  wallet: "J1B5P6LeXPDLpsTKY8w7TXFW7zPN7r5MQzBePMNofD6A",
  text: "imperial:mobile-connect:J1B5P6LeXPDLpsTKY8w7TXFW7zPN7r5MQzBePMNofD6A:1765634400000",
  refreshAtMilliseconds: NOW + 220_000,
};
const READY = {
  origin: "connect" as const,
  walletId: "Phantom",
  walletName: "Phantom",
  address: MESSAGE.wallet,
  message: MESSAGE,
};

describe("describeWalletFailure", () => {
  it("shows the wallet's own words as the wallet's, and allows a retry after a decline", () => {
    expect(
      describeWalletFailure({ kind: "declined", walletMessage: "User rejected the request." }),
    ).toEqual({
      title: SIGN_IN_COPY.walletDeclined,
      detail: "Your wallet said: User rejected the request.",
      retryAvailableAtMilliseconds: null,
      canRetryWithSameWallet: true,
    });
  });

  it("offers only another wallet when this one cannot sign or alters messages", () => {
    expect(describeWalletFailure({ kind: "cannot_sign" }).canRetryWithSameWallet).toBe(false);
    expect(describeWalletFailure({ kind: "message_altered" }).canRetryWithSameWallet).toBe(false);
  });
});

describe("describeSignInFailure", () => {
  it("turns a throttled sign-in into a countdown", () => {
    const error = describeSignInFailure(
      { kind: "http", status: 503, code: "SIGN_IN_BUSY", message: "busy", retryAfterSeconds: 12 },
      NOW,
    );
    expect(error.title).toBe(SESSION_COPY.signInThrottled(12));
    expect(error.retryAvailableAtMilliseconds).toBe(NOW + 12_000);
  });

  it("shows chop-api's message (which carries Imperial's refusal verbatim) as the detail", () => {
    const error = describeSignInFailure(
      {
        kind: "http",
        status: 400,
        code: "SIGN_IN_REFUSED",
        message: "Nonce already used",
        retryAfterSeconds: null,
      },
      NOW,
    );
    expect(error).toEqual({
      title: SESSION_COPY.signInFailedTitle,
      detail: "Nonce already used",
      retryAvailableAtMilliseconds: null,
      canRetryWithSameWallet: true,
    });
  });
});

describe("toSignInStepView", () => {
  it("shows no message step while choosing or connecting a wallet", () => {
    expect(toSignInStepView({ step: "idle" })).toBeNull();
    expect(
      toSignInStepView({ step: "choosing_wallet", origin: "connect", error: null }),
    ).toBeNull();
    expect(
      toSignInStepView({
        step: "connecting",
        origin: "connect",
        walletId: "Phantom",
        walletName: "Phantom",
      }),
    ).toBeNull();
  });

  it("shows the exact message while reviewing, signing and submitting", () => {
    for (const step of ["reviewing_message", "awaiting_signature", "submitting"] as const) {
      const state: SignInFlowState = { ...READY, step };
      expect(toSignInStepView(state)?.messageText).toBe(MESSAGE.text);
    }
  });

  it("sends wallet failures without an account back to the wallet list", () => {
    const error = describeWalletFailure({ kind: "no_account" });
    expect(
      toSignInStepView({
        step: "failed",
        origin: "connect",
        walletId: "x",
        walletName: "x",
        address: null,
        error,
      }),
    ).toBeNull();
    expect(
      toSignInStepView({
        step: "failed",
        origin: "connect",
        walletId: "x",
        walletName: "x",
        address: MESSAGE.wallet,
        error,
      })?.phase,
    ).toBe("failed");
  });

  it("marks the wallet prompt and submission as busy", () => {
    expect(isFlowBusy({ ...READY, step: "awaiting_signature" })).toBe(true);
    expect(isFlowBusy({ ...READY, step: "submitting" })).toBe(true);
    expect(isFlowBusy({ ...READY, step: "reviewing_message" })).toBe(false);
  });
});
