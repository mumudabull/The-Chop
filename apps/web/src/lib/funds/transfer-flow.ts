// File: apps/web/src/lib/funds/transfer-flow.ts
// Purpose: the deposit and withdraw flow (T5) without React or network: its states (editing, preparing, waiting for
// the wallet, submitting, confirming, done, failed), amount validation against the wallet balance or what is
// withdrawable now, the withdrawable and equity figures shown on the Withdraw tab, and every failure message the
// dialog can show. Failures keep the request so the form keeps its values (UX/UI spec 3.4, item 3).

import type { ChopApiFailure } from "../chop-api/chop-api-request";
import { FUNDS_COPY, RATE_LIMIT_COPY } from "../interface-copy";
import { isSessionEndedFailure } from "../session/session-api";
import type { TransactionSignFailure } from "../wallets/solana-wallets";
import type { FundsOverview, TransferMode, TransferStatus } from "./funds-api";
import { formatUsdcAmount, parseUsdcToBaseUnits } from "./usdc-amount";

export interface TransferRequest {
  readonly mode: TransferMode;
  readonly profileIndex: number;
  readonly amountBaseUnits: number;
}

/** The step shown as current while a transfer is in flight. */
export type TransferStep = "preparing" | "awaiting_signature" | "submitting" | "confirming";

export interface TransferFailureView {
  readonly title: string;
  readonly detail: string | null;
  /** Shown with an explorer link when the transaction reached Solana. */
  readonly signature: string | null;
  /**
   * `rebuild`: offer Try again (a fresh transaction is built; nothing from the failed one is resent).
   * `check_explorer`: the transaction may still land, so no retry is offered; the user checks the explorer first.
   */
  readonly recovery: "rebuild" | "check_explorer";
  /** Local time (Unix ms) before which Try again stays disabled, when chop-api asked for a wait. */
  readonly retryAvailableAtMilliseconds: number | null;
  /** True when the session ended: the dialog points the user to sign in again. */
  readonly sessionEnded: boolean;
}

export type TransferFlowState =
  | { readonly phase: "editing" }
  | {
      readonly phase: "in_progress";
      readonly step: TransferStep;
      readonly request: TransferRequest;
      readonly walletName: string;
      readonly signature: string | null;
      /** The submit answer was lost; the transaction is followed by its signature, never resent. */
      readonly outcomeUnknown: boolean;
    }
  | { readonly phase: "succeeded"; readonly request: TransferRequest; readonly signature: string }
  | {
      readonly phase: "failed";
      readonly request: TransferRequest;
      readonly failedStep: TransferStep;
      readonly failure: TransferFailureView;
    };

export const EDITING_FLOW: TransferFlowState = Object.freeze({ phase: "editing" });

/** True while the dialog must not close: the wallet prompt is open or a request is in flight. */
export function isTransferBusy(state: TransferFlowState): boolean {
  return state.phase === "in_progress" && state.step !== "confirming";
}

/** Solana Explorer page for a transaction (mainnet). */
export function explorerTransactionUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}`;
}

/** How long the dialog follows a submitted transaction before saying it is still unconfirmed. */
export const CONFIRMATION_DEADLINE_MILLISECONDS = 120_000;
/** Pause between confirmation reads (a status read is cheap; Solana confirms in a few seconds). */
export const CONFIRMATION_POLL_MILLISECONDS = 2_000;

export interface AmountCheck {
  /** Parsed amount, or null when the text is empty or not an amount. */
  readonly baseUnits: number | null;
  /** Shown under the field; null when there is nothing to say (including an empty field). */
  readonly error: string | null;
  readonly canSubmit: boolean;
}

/**
 * Validates the amount field. `maximumBaseUnits` is the wallet's USDC (deposit) or what is withdrawable now
 * (withdraw); null when it could not be read, in which case Imperial's own check decides and its refusal is shown.
 * [Imperial] Imperial publishes no minimum amount beyond "greater than zero" (live answer 2026-12-13).
 */
export function checkAmount(
  text: string,
  mode: TransferMode,
  maximumBaseUnits: number | null,
): AmountCheck {
  if (text.trim() === "") {
    return { baseUnits: null, error: null, canSubmit: false };
  }
  const baseUnits = parseUsdcToBaseUnits(text);
  if (baseUnits === null) {
    return { baseUnits: null, error: FUNDS_COPY.amountInvalid, canSubmit: false };
  }
  if (baseUnits === 0) {
    return { baseUnits, error: FUNDS_COPY.amountZero, canSubmit: false };
  }
  if (maximumBaseUnits !== null && baseUnits > maximumBaseUnits) {
    const maximumText = formatUsdcAmount(maximumBaseUnits);
    return {
      baseUnits,
      error:
        mode === "deposit"
          ? FUNDS_COPY.amountAboveWallet(maximumText)
          : FUNDS_COPY.amountAboveWithdrawable(maximumText),
      canSubmit: false,
    };
  }
  return { baseUnits, error: null, canSubmit: true };
}

export interface WithdrawalView {
  /** The profile's own USDC plus what its Cross margin allows out now. */
  readonly withdrawableNowBaseUnits: number;
  /** True when the Cross margin could not be read, so only the profile's own USDC is counted. */
  readonly isPartial: boolean;
  /** Profile USDC plus Cross margin equity; null when the Cross margin equity is unknown. */
  readonly equityBaseUnits: number | null;
  readonly heldProfitBaseUnits: number | null;
  /** Unix seconds when the next held profit becomes withdrawable. */
  readonly profitAvailableAt: number | null;
  readonly liquidationPending: boolean;
}

/**
 * What the Withdraw tab shows for the selected profile. Imperial's build-tx, called with the owner's session, moves
 * what the profile lacks out of the Cross margin first (spec, BuildDepositTxRequest 400 description), so both count.
 * [Assumption] Collateral in isolated margin accounts is not withdrawable from here: it must be released from its
 * position first (T7), so it is not counted.
 */
export function deriveWithdrawal(overview: FundsOverview): WithdrawalView {
  const profile = overview.profiles.find(
    (candidate) => candidate.profileIndex === overview.profileIndex,
  );
  const idle = profile?.idleUsdcBaseUnits ?? 0;
  const cross = overview.crossMargin;
  if (cross.status === "unavailable") {
    return {
      withdrawableNowBaseUnits: idle,
      isPartial: true,
      equityBaseUnits: null,
      heldProfitBaseUnits: null,
      profitAvailableAt: null,
      liquidationPending: false,
    };
  }
  return {
    withdrawableNowBaseUnits: idle + (cross.withdrawableNowBaseUnits ?? 0),
    isPartial: cross.withdrawableNowBaseUnits === null,
    equityBaseUnits: cross.equityBaseUnits === null ? null : idle + cross.equityBaseUnits,
    heldProfitBaseUnits:
      cross.heldProfitBaseUnits !== null && cross.heldProfitBaseUnits > 0
        ? cross.heldProfitBaseUnits
        : null,
    profitAvailableAt: cross.profitAvailableAt,
    liquidationPending: cross.liquidationPending === true,
  };
}

/** The maximum for the amount field: wallet USDC for a deposit, withdrawable now for a withdrawal. */
export function maximumForMode(overview: FundsOverview, mode: TransferMode): number | null {
  if (mode === "withdraw") {
    return deriveWithdrawal(overview).withdrawableNowBaseUnits;
  }
  return overview.walletUsdc.status === "available" ? overview.walletUsdc.baseUnits : null;
}

function rebuildFailure(
  title: string,
  detail: string | null,
  overrides: Partial<TransferFailureView> = {},
): TransferFailureView {
  return {
    title,
    detail,
    signature: null,
    recovery: "rebuild",
    retryAvailableAtMilliseconds: null,
    sessionEnded: false,
    ...overrides,
  };
}

/** The wallet did not return a usable signed transaction. Nothing was sent. */
export function describeSignFailure(failure: TransactionSignFailure): TransferFailureView {
  switch (failure.kind) {
    case "declined":
      return rebuildFailure(
        FUNDS_COPY.declinedTitle,
        failure.walletMessage === null
          ? FUNDS_COPY.declinedDetail
          : `${FUNDS_COPY.declinedDetail} ${FUNDS_COPY.walletSaid(failure.walletMessage)}`,
      );
    case "cannot_sign_transactions":
      return rebuildFailure(FUNDS_COPY.submitFailedTitle, FUNDS_COPY.cannotSignTransactions);
    case "transaction_altered":
      return rebuildFailure(FUNDS_COPY.submitFailedTitle, FUNDS_COPY.transactionAltered);
  }
}

/**
 * A chop-api failure while building or submitting. Imperial's refusal text (TRANSFER_REFUSED) is shown verbatim
 * under a fixed heading; chop-api's own messages are written for the user and shown as they are.
 */
export function describeRequestFailure(
  failure: ChopApiFailure,
  stage: "build" | "submit",
  nowMilliseconds: number,
): TransferFailureView {
  if (isSessionEndedFailure(failure)) {
    return rebuildFailure(FUNDS_COPY.submitFailedTitle, FUNDS_COPY.sessionEnded, {
      sessionEnded: true,
    });
  }
  if (failure.code === "TRANSFER_REFUSED") {
    return rebuildFailure(FUNDS_COPY.refusedTitle, failure.message);
  }
  const title = stage === "build" ? FUNDS_COPY.buildFailedTitle : FUNDS_COPY.submitFailedTitle;
  if (failure.status === 429) {
    const waitSeconds = failure.retryAfterSeconds ?? 10;
    return rebuildFailure(title, RATE_LIMIT_COPY.tryAgainIn(waitSeconds), {
      retryAvailableAtMilliseconds: nowMilliseconds + waitSeconds * 1000,
    });
  }
  return rebuildFailure(title, failure.message);
}

/**
 * True when a failed submit may still have reached Solana, so the transfer must be followed by its signature and
 * never rebuilt: no answer arrived (network, aborted), the answer could not be read, or chop-api answered 5xx. A 4xx
 * is a definite refusal before anything was sent (chop-api checks the transaction, the session and its own rate limit
 * before it sends, and a 429 from Solana means the send itself was refused).
 */
export function isAmbiguousSubmitFailure(failure: ChopApiFailure): boolean {
  if (failure.kind !== "http") {
    return true;
  }
  return failure.status === null || failure.status >= 500;
}

/** A submitted transaction that will not confirm (failed on chain or expired), or is still unconfirmed. */
export function describeUnconfirmed(
  state: TransferStatus["state"] | "deadline_passed",
  signature: string,
): TransferFailureView {
  switch (state) {
    case "failed":
      return rebuildFailure(FUNDS_COPY.notConfirmedTitle, FUNDS_COPY.notConfirmedFailedDetail, {
        signature,
      });
    case "expired":
      return rebuildFailure(FUNDS_COPY.notConfirmedTitle, FUNDS_COPY.notConfirmedExpiredDetail, {
        signature,
      });
    case "pending":
    case "confirmed":
    case "deadline_passed":
      return {
        title: FUNDS_COPY.stillPendingTitle,
        detail: FUNDS_COPY.stillPendingDetail,
        signature,
        recovery: "check_explorer",
        retryAvailableAtMilliseconds: null,
        sessionEnded: false,
      };
  }
}
