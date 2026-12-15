// File: apps/web/src/lib/funds/transfer-flow.test.ts
// Purpose: unit tests for the deposit and withdraw flow rules (T5): amount validation against the wallet or the
// withdrawable amount, what the Withdraw tab counts, and how each failure is described, including which failures
// may offer Try again (a fresh build) and which must send the user to the explorer first.

import { describe, expect, it } from "vitest";
import type { ChopApiFailure } from "../chop-api/chop-api-request";
import { FUNDS_COPY, RATE_LIMIT_COPY } from "../interface-copy";
import type { CrossMarginFunds, FundsOverview } from "./funds-api";
import {
  checkAmount,
  deriveWithdrawal,
  describeRequestFailure,
  describeSignFailure,
  describeUnconfirmed,
  explorerTransactionUrl,
  isAmbiguousSubmitFailure,
  isTransferBusy,
  maximumForMode,
  type TransferFlowState,
} from "./transfer-flow";

const WALLET = "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T";
const SIGNATURE =
  "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";

const AVAILABLE_CROSS_MARGIN: CrossMarginFunds = {
  status: "available",
  equityBaseUnits: 12_000_000,
  withdrawableNowBaseUnits: 10_000_000,
  withdrawableTotalBaseUnits: 11_000_000,
  heldProfitBaseUnits: 1_000_000,
  profitAvailableAt: 1_800_000_000,
  profitFullyAvailableAt: 1_800_003_600,
  openPositions: 1,
  liquidationPending: false,
};

function overviewWith(parts: Partial<FundsOverview> = {}): FundsOverview {
  return {
    wallet: WALLET,
    profileIndex: 1,
    profiles: [0, 1, 2, 3, 4, 5].map((profileIndex) => ({
      profileIndex,
      name: null,
      marginMode: "unified",
      idleUsdcBaseUnits: profileIndex === 1 ? 5_000_000 : 0,
    })),
    walletUsdc: { status: "available", baseUnits: 40_000_000 },
    crossMargin: AVAILABLE_CROSS_MARGIN,
    ...parts,
  };
}

function failure(parts: Partial<ChopApiFailure>): ChopApiFailure {
  return {
    kind: "http",
    status: 502,
    code: "TRANSFER_NOT_BUILT",
    message: "Imperial could not prepare the transaction. Nothing was moved.",
    retryAfterSeconds: null,
    ...parts,
  };
}

describe("checkAmount", () => {
  it("says nothing about an empty field and blocks submit", () => {
    expect(checkAmount("  ", "deposit", 10)).toEqual({
      baseUnits: null,
      error: null,
      canSubmit: false,
    });
  });

  it("explains invalid text and zero", () => {
    expect(checkAmount("1.1234567", "deposit", null)).toEqual({
      baseUnits: null,
      error: FUNDS_COPY.amountInvalid,
      canSubmit: false,
    });
    expect(checkAmount("0.00", "withdraw", null)).toEqual({
      baseUnits: 0,
      error: FUNDS_COPY.amountZero,
      canSubmit: false,
    });
  });

  it("caps a deposit at the wallet's USDC and a withdrawal at the withdrawable amount", () => {
    expect(checkAmount("40.000001", "deposit", 40_000_000)).toEqual({
      baseUnits: 40_000_001,
      error: FUNDS_COPY.amountAboveWallet("40.00"),
      canSubmit: false,
    });
    expect(checkAmount("15.5", "withdraw", 15_000_000)).toEqual({
      baseUnits: 15_500_000,
      error: FUNDS_COPY.amountAboveWithdrawable("15.00"),
      canSubmit: false,
    });
    expect(checkAmount("40", "deposit", 40_000_000).canSubmit).toBe(true);
  });

  it("leaves the decision to Imperial when the maximum is unknown", () => {
    expect(checkAmount("1000000", "deposit", null)).toEqual({
      baseUnits: 1_000_000_000_000,
      error: null,
      canSubmit: true,
    });
  });
});

describe("deriveWithdrawal", () => {
  it("adds the profile's own USDC to the Cross margin's withdrawable amount and equity", () => {
    expect(deriveWithdrawal(overviewWith())).toEqual({
      withdrawableNowBaseUnits: 15_000_000,
      isPartial: false,
      equityBaseUnits: 17_000_000,
      heldProfitBaseUnits: 1_000_000,
      profitAvailableAt: 1_800_000_000,
      liquidationPending: false,
    });
  });

  it("counts only the profile's USDC, marked partial, when the Cross margin could not be read", () => {
    const view = deriveWithdrawal(
      overviewWith({ crossMargin: { status: "unavailable", message: "Imperial did not answer." } }),
    );
    expect(view).toEqual({
      withdrawableNowBaseUnits: 5_000_000,
      isPartial: true,
      equityBaseUnits: null,
      heldProfitBaseUnits: null,
      profitAvailableAt: null,
      liquidationPending: false,
    });
  });

  it("treats unknown Cross fields as unknown, never as zero", () => {
    const view = deriveWithdrawal(
      overviewWith({
        crossMargin: {
          status: "available",
          equityBaseUnits: null,
          withdrawableNowBaseUnits: null,
          withdrawableTotalBaseUnits: null,
          heldProfitBaseUnits: 0,
          profitAvailableAt: null,
          profitFullyAvailableAt: null,
          openPositions: null,
          liquidationPending: true,
        },
      }),
    );
    expect(view.withdrawableNowBaseUnits).toBe(5_000_000);
    expect(view.isPartial).toBe(true);
    expect(view.equityBaseUnits).toBeNull();
    // A zero hold shows no notice.
    expect(view.heldProfitBaseUnits).toBeNull();
    expect(view.liquidationPending).toBe(true);
  });

  it("adds a negative Cross equity, so equity can fall below the profile's own USDC", () => {
    const view = deriveWithdrawal(
      overviewWith({ crossMargin: { ...AVAILABLE_CROSS_MARGIN, equityBaseUnits: -2_000_000 } }),
    );
    expect(view.equityBaseUnits).toBe(3_000_000);
  });
});

describe("maximumForMode", () => {
  it("uses the wallet's USDC for deposits, or null when it could not be read", () => {
    expect(maximumForMode(overviewWith(), "deposit")).toBe(40_000_000);
    expect(
      maximumForMode(
        overviewWith({ walletUsdc: { status: "unavailable", message: "No answer." } }),
        "deposit",
      ),
    ).toBeNull();
  });

  it("uses the withdrawable amount for withdrawals", () => {
    expect(maximumForMode(overviewWith(), "withdraw")).toBe(15_000_000);
  });
});

describe("isTransferBusy", () => {
  const request = { mode: "deposit", profileIndex: 0, amountBaseUnits: 1 } as const;
  const inProgress = (
    step: "preparing" | "awaiting_signature" | "submitting" | "confirming",
  ): TransferFlowState => ({
    phase: "in_progress",
    step,
    request,
    walletName: "Phantom",
    signature: null,
    outcomeUnknown: false,
  });

  it("holds the dialog open until the transaction has been handed to Solana", () => {
    expect(isTransferBusy(inProgress("preparing"))).toBe(true);
    expect(isTransferBusy(inProgress("awaiting_signature"))).toBe(true);
    expect(isTransferBusy(inProgress("submitting"))).toBe(true);
    expect(isTransferBusy(inProgress("confirming"))).toBe(false);
    expect(isTransferBusy({ phase: "editing" })).toBe(false);
    expect(isTransferBusy({ phase: "succeeded", request, signature: SIGNATURE })).toBe(false);
  });
});

describe("explorerTransactionUrl", () => {
  it("links the mainnet Solana Explorer page for the signature", () => {
    expect(explorerTransactionUrl(SIGNATURE)).toBe(`https://explorer.solana.com/tx/${SIGNATURE}`);
  });
});

describe("describeSignFailure", () => {
  it("says nothing was sent when the user declines, quoting the wallet when it explained", () => {
    expect(describeSignFailure({ kind: "declined", walletMessage: null })).toMatchObject({
      title: FUNDS_COPY.declinedTitle,
      detail: FUNDS_COPY.declinedDetail,
      recovery: "rebuild",
      signature: null,
    });
    expect(
      describeSignFailure({ kind: "declined", walletMessage: "User rejected the request." }).detail,
    ).toBe(`${FUNDS_COPY.declinedDetail} ${FUNDS_COPY.walletSaid("User rejected the request.")}`);
  });

  it("explains a wallet that cannot sign transactions or altered the transaction", () => {
    expect(describeSignFailure({ kind: "cannot_sign_transactions" }).detail).toBe(
      FUNDS_COPY.cannotSignTransactions,
    );
    expect(describeSignFailure({ kind: "transaction_altered" }).detail).toBe(
      FUNDS_COPY.transactionAltered,
    );
  });
});

describe("describeRequestFailure", () => {
  it("shows Imperial's refusal verbatim under a fixed heading", () => {
    const view = describeRequestFailure(
      failure({
        status: 422,
        code: "TRANSFER_REFUSED",
        message: "Transfer amount exceeds available balance",
      }),
      "build",
      0,
    );
    expect(view).toMatchObject({
      title: FUNDS_COPY.refusedTitle,
      detail: "Transfer amount exceeds available balance",
      recovery: "rebuild",
      sessionEnded: false,
    });
  });

  it("points to signing in again when the session ended", () => {
    const view = describeRequestFailure(
      failure({ status: 401, code: "SESSION_INVALID" }),
      "submit",
      0,
    );
    expect(view.sessionEnded).toBe(true);
    expect(view.detail).toBe(FUNDS_COPY.sessionEnded);
  });

  it("waits out a rate limit before Try again is offered", () => {
    const view = describeRequestFailure(
      failure({ status: 429, code: "RATE_LIMITED", retryAfterSeconds: 7 }),
      "build",
      1_000,
    );
    expect(view.title).toBe(FUNDS_COPY.buildFailedTitle);
    expect(view.detail).toBe(RATE_LIMIT_COPY.tryAgainIn(7));
    expect(view.retryAvailableAtMilliseconds).toBe(8_000);
  });

  it("uses a 10 second wait when a 429 carries no Retry-After", () => {
    const view = describeRequestFailure(
      failure({ status: 429, code: "RATE_LIMITED" }),
      "submit",
      0,
    );
    expect(view.title).toBe(FUNDS_COPY.submitFailedTitle);
    expect(view.retryAvailableAtMilliseconds).toBe(10_000);
  });

  it("shows chop-api's own message for other failures", () => {
    const view = describeRequestFailure(failure({}), "build", 0);
    expect(view).toMatchObject({
      title: FUNDS_COPY.buildFailedTitle,
      detail: "Imperial could not prepare the transaction. Nothing was moved.",
      retryAvailableAtMilliseconds: null,
    });
  });
});

describe("describeUnconfirmed", () => {
  it("offers a fresh build when Solana failed or expired the transaction", () => {
    expect(describeUnconfirmed("failed", SIGNATURE)).toMatchObject({
      detail: FUNDS_COPY.notConfirmedFailedDetail,
      signature: SIGNATURE,
      recovery: "rebuild",
    });
    expect(describeUnconfirmed("expired", SIGNATURE)).toMatchObject({
      detail: FUNDS_COPY.notConfirmedExpiredDetail,
      recovery: "rebuild",
    });
  });

  it("never offers Try again while the transaction may still land", () => {
    for (const state of ["pending", "deadline_passed"] as const) {
      expect(describeUnconfirmed(state, SIGNATURE)).toMatchObject({
        title: FUNDS_COPY.stillPendingTitle,
        recovery: "check_explorer",
        signature: SIGNATURE,
      });
    }
  });
});

describe("isAmbiguousSubmitFailure", () => {
  it("treats a submit with no readable answer or a server error as possibly sent", () => {
    for (const parts of [
      { kind: "network", status: null, code: "NETWORK_ERROR" },
      { kind: "aborted", status: null, code: "ABORTED" },
      { kind: "invalid_response", status: 200, code: "INVALID_RESPONSE" },
      { kind: "http", status: 502, code: "SOLANA_UNAVAILABLE" },
      { kind: "http", status: 504, code: "GATEWAY_TIMEOUT" },
    ] as const) {
      expect(isAmbiguousSubmitFailure(failure(parts)), parts.code).toBe(true);
    }
  });

  it("treats chop-api's 4xx refusals as definite: nothing was sent", () => {
    for (const parts of [
      { status: 401, code: "SESSION_INVALID" },
      { status: 409, code: "TRANSFER_NOT_FOUND" },
      { status: 422, code: "TRANSACTION_REJECTED" },
      { status: 422, code: "SIGNATURE_INVALID" },
      { status: 429, code: "RATE_LIMITED" },
      { status: 429, code: "SOLANA_RATE_LIMITED" },
    ] as const) {
      expect(isAmbiguousSubmitFailure(failure(parts)), parts.code).toBe(false);
    }
  });
});
