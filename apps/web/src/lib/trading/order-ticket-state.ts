// File: apps/web/src/lib/trading/order-ticket-state.ts
// Purpose: the order ticket's state machine (passdown v2 2.4 b): Draft, Review (with Imperial's preflight verdict),
// Submitting, Checking (after an order whose outcome is unknown, before another submit is allowed) and Result
// (accepted, refused verbatim, or not sent). The reducer is pure: it never sends anything, and it refuses transitions
// that would let a second order start while one is in flight or unchecked. Also builds the order instructions sent to
// chop-api from the draft and the latest preview, reads an order check for rows created since the submit, and holds
// the degen ticket's two rules: leverage defaults to the market maximum until chosen, and one tap is for market opens.

import type { ChopApiFailure } from "../chop-api/chop-api-request";
import {
  canonicalDecimalText,
  numberToDecimalText,
  parsePositiveDecimal,
} from "./order-ticket-math";
import type {
  OrderCheck,
  OrderCheckOrder,
  OrderInstruction,
  OrderRefusal,
  OrderResult,
  OrderSubmission,
  TradePosition,
  TradePreview,
} from "./trading-api";

export type TicketOrderType = "market" | "limit" | "take_profit" | "stop_loss";
export type TicketSide = "long" | "short";

/** What the trader has entered. Kept through every phase, so a refusal or an expired session never loses it. */
export interface OrderDraft {
  readonly side: TicketSide;
  readonly orderType: TicketOrderType;
  /** Margin committed to the position, USDC decimal text as typed. */
  readonly collateralText: string;
  readonly leverage: number;
  /**
   * False until the trader picks a leverage. While false the ticket shows and prices the market's maximum (the
   * degen default) in place of `leverage`; see `resolveDraftLeverage`.
   */
  readonly hasChosenLeverage: boolean;
  readonly limitPriceText: string;
  readonly triggerPriceText: string;
  /** The trader's slippage limit, or null to use chop-api's configured default. */
  readonly slippageBps: number | null;
  /** Explicit consent to leverage above the trader's cap (passdown 2.4 b, Calm Guardrails). */
  readonly proceedAboveCap: boolean;
  /** The position TP, SL and close act on, when the profile holds more than one on this market. */
  readonly selectedPositionId: string | null;
}

export const INITIAL_DRAFT: OrderDraft = Object.freeze({
  side: "long",
  orderType: "market",
  collateralText: "",
  leverage: 2,
  hasChosenLeverage: false,
  limitPriceText: "",
  triggerPriceText: "",
  slippageBps: null,
  proceedAboveCap: false,
  selectedPositionId: null,
});

export type PreflightState =
  | { readonly status: "checking" }
  | { readonly status: "passed" }
  /** Imperial said the order would be refused; its text is shown verbatim and Confirm stays disabled. */
  | { readonly status: "refused"; readonly refusal: OrderRefusal }
  /** The check could not run (network, rate limit). Advisory only: Confirm stays available. */
  | { readonly status: "unavailable"; readonly message: string };

/** The prices on screen when Review opened, compared with a fresh quote at Confirm. */
export interface ReviewedPrices {
  readonly estimatedEntryPrice: number | null;
  readonly liquidationPrice: number | null;
}

export type OrderCheckState =
  | { readonly status: "loading" }
  | { readonly status: "done"; readonly check: OrderCheck; readonly findings: OrderCheckFindings }
  | { readonly status: "failed"; readonly message: string };

export type UnknownOutcomeReason =
  "timeout" | "connection_lost" | "imperial_unconfirmed" | "imperial_error" | "no_answer";

export type TicketOutcome =
  | { readonly kind: "accepted"; readonly result: Extract<OrderResult, { outcome: "accepted" }> }
  | { readonly kind: "refused"; readonly refusal: OrderRefusal }
  /** chop-api refused the request before Imperial saw it (input, session, another order in flight). */
  | { readonly kind: "not_sent"; readonly failure: ChopApiFailure };

export type TicketPhase =
  | { readonly name: "draft" }
  | {
      readonly name: "review";
      readonly instruction: OrderInstruction;
      readonly preflight: PreflightState;
      readonly reviewedPrices: ReviewedPrices | null;
      /** A fresh quote at Confirm moved the prices; the trader must look again and press Confirm once more. */
      readonly pricesChanged: boolean;
    }
  | {
      readonly name: "submitting";
      readonly instruction: OrderInstruction;
      readonly clientOrderId: string;
      /** Epoch milliseconds when Confirm was pressed, for the order check window. */
      readonly submittedAtEpoch: number;
    }
  | {
      readonly name: "checking";
      readonly instruction: OrderInstruction;
      readonly submittedAtEpoch: number;
      readonly reason: UnknownOutcomeReason;
      /** Imperial's own words about the unconfirmed submission, when it sent any. */
      readonly imperialMessage: string | null;
      readonly check: OrderCheckState;
    }
  | {
      readonly name: "result";
      readonly instruction: OrderInstruction;
      readonly outcome: TicketOutcome;
    };

export interface TicketState {
  readonly draft: OrderDraft;
  readonly phase: TicketPhase;
}

export const INITIAL_TICKET_STATE: TicketState = Object.freeze({
  draft: INITIAL_DRAFT,
  phase: Object.freeze({ name: "draft" }),
});

export type TicketAction =
  | { readonly type: "edit"; readonly changes: Partial<OrderDraft> }
  | {
      readonly type: "review_opened";
      readonly instruction: OrderInstruction;
      readonly reviewedPrices: ReviewedPrices | null;
    }
  | {
      readonly type: "preflight_settled";
      readonly preflight: Exclude<PreflightState, { status: "checking" }>;
    }
  | { readonly type: "prices_changed"; readonly reviewedPrices: ReviewedPrices }
  | { readonly type: "back_to_draft" }
  | {
      readonly type: "submit_started";
      readonly instruction: OrderInstruction;
      readonly clientOrderId: string;
      readonly submittedAtEpoch: number;
    }
  | {
      readonly type: "submit_settled";
      readonly clientOrderId: string;
      readonly submission: OrderSubmission;
    }
  | { readonly type: "check_started" }
  | { readonly type: "check_settled"; readonly check: OrderCheck }
  | { readonly type: "check_failed"; readonly message: string }
  | { readonly type: "result_dismissed" };

/** Draft fields that only make sense for one order type are left alone; the trader may switch back. */
function applyEdit(draft: OrderDraft, changes: Partial<OrderDraft>): OrderDraft {
  const next = { ...draft, ...changes };
  // Any leverage edit is the trader's own choice from then on, including choosing the market maximum.
  if (changes.leverage !== undefined) {
    next.hasChosenLeverage = true;
  }
  // Consent above the cap is given for one leverage; changing leverage asks again.
  if (
    changes.leverage !== undefined &&
    changes.leverage !== draft.leverage &&
    changes.proceedAboveCap === undefined
  ) {
    next.proceedAboveCap = false;
  }
  return next;
}

export function ticketReducer(state: TicketState, action: TicketAction): TicketState {
  const { phase } = state;
  switch (action.type) {
    case "edit":
      // Inputs are read-only once an order is on its way or unchecked; in Review an edit returns to Draft.
      if (phase.name === "submitting" || phase.name === "checking") {
        return state;
      }
      return { draft: applyEdit(state.draft, action.changes), phase: { name: "draft" } };

    case "review_opened":
      if (phase.name !== "draft") {
        return state;
      }
      return {
        ...state,
        phase: {
          name: "review",
          instruction: action.instruction,
          preflight: { status: "checking" },
          reviewedPrices: action.reviewedPrices,
          pricesChanged: false,
        },
      };

    case "preflight_settled":
      if (phase.name !== "review" || phase.preflight.status !== "checking") {
        return state;
      }
      return { ...state, phase: { ...phase, preflight: action.preflight } };

    case "prices_changed":
      if (phase.name !== "review") {
        return state;
      }
      return {
        ...state,
        phase: { ...phase, reviewedPrices: action.reviewedPrices, pricesChanged: true },
      };

    case "back_to_draft":
      if (phase.name !== "review") {
        return state;
      }
      return { ...state, phase: { name: "draft" } };

    case "submit_started":
      // Only from Review, and never while Imperial's preflight is refusing the order.
      if (
        phase.name !== "review" ||
        phase.preflight.status === "refused" ||
        phase.preflight.status === "checking"
      ) {
        return state;
      }
      return {
        ...state,
        phase: {
          name: "submitting",
          instruction: action.instruction,
          clientOrderId: action.clientOrderId,
          submittedAtEpoch: action.submittedAtEpoch,
        },
      };

    case "submit_settled":
      if (phase.name !== "submitting" || phase.clientOrderId !== action.clientOrderId) {
        return state;
      }
      return { ...state, phase: phaseAfterSubmission(phase, action.submission) };

    case "check_started":
      if (phase.name !== "checking") {
        return state;
      }
      return { ...state, phase: { ...phase, check: { status: "loading" } } };

    case "check_settled":
      if (phase.name !== "checking") {
        return state;
      }
      return {
        ...state,
        phase: {
          ...phase,
          check: {
            status: "done",
            check: action.check,
            findings: readOrderCheck(action.check, phase.submittedAtEpoch),
          },
        },
      };

    case "check_failed":
      if (phase.name !== "checking") {
        return state;
      }
      return {
        ...state,
        phase: { ...phase, check: { status: "failed", message: action.message } },
      };

    case "result_dismissed":
      // Leaving the check is allowed only after Imperial has been read at least once.
      if (phase.name === "result" || (phase.name === "checking" && phase.check.status === "done")) {
        return { ...state, phase: { name: "draft" } };
      }
      return state;
  }
}

function phaseAfterSubmission(
  phase: Extract<TicketPhase, { name: "submitting" }>,
  submission: OrderSubmission,
): TicketPhase {
  const { instruction, submittedAtEpoch } = phase;
  switch (submission.kind) {
    case "answered":
      return phaseForAnsweredResult(phase, submission.result);
    case "not_sent":
      return {
        name: "result",
        instruction,
        outcome: { kind: "not_sent", failure: submission.failure },
      };
    case "signed_out":
      return {
        name: "result",
        instruction,
        outcome: {
          kind: "not_sent",
          failure: {
            kind: "http",
            status: 401,
            code: "MISSING_SESSION",
            message: "Your session ended before the order was sent. Nothing was placed.",
            retryAfterSeconds: null,
          },
        },
      };
    case "unknown":
      return {
        name: "checking",
        instruction,
        submittedAtEpoch,
        reason: "no_answer",
        imperialMessage: null,
        check: { status: "loading" },
      };
  }
}

function phaseForAnsweredResult(
  phase: Extract<TicketPhase, { name: "submitting" }>,
  result: OrderResult,
): TicketPhase {
  const { instruction, submittedAtEpoch } = phase;
  switch (result.outcome) {
    case "accepted":
      return { name: "result", instruction, outcome: { kind: "accepted", result } };
    case "refused":
      return { name: "result", instruction, outcome: { kind: "refused", refusal: result.refusal } };
    case "unknown":
      return {
        name: "checking",
        instruction,
        submittedAtEpoch,
        reason: result.reason,
        imperialMessage: result.message,
        check: { status: "loading" },
      };
  }
}

/**
 * The draft the ticket shows, prices and sends. Until the trader picks a leverage, that is the market's maximum
 * (the degen default); with no market loaded yet, the stored leverage stands in. The result is marked as chosen so
 * an instruction built from it carries the leverage the trader saw.
 */
export function resolveDraftLeverage(
  draft: OrderDraft,
  maximumLeverage: number | null,
): OrderDraft {
  if (draft.hasChosenLeverage || maximumLeverage === null) {
    return draft;
  }
  return { ...draft, leverage: maximumLeverage };
}

/**
 * One tap applies to market opens only: a limit, take profit, stop loss or close always goes through Review. The
 * order is still sent through Review's own path (Imperial's preflight must pass first), so every double-fill guard
 * stays in force; one tap only removes the second press.
 */
export function isOneTapOrder(draft: OrderDraft): boolean {
  return draft.orderType === "market";
}

/** True while an order is on its way or its outcome is unchecked: nothing else may be sent. */
export function isOrderLocked(phase: TicketPhase): boolean {
  return phase.name === "submitting" || phase.name === "checking";
}

/* Order check ------------------------------------------------------------------------------------------------ */

export interface OrderCheckFindings {
  /** Live and recent orders from this profile created since the submit (chop-api already filtered by time). */
  readonly orders: readonly OrderCheckOrder[];
  /** Positions on this market opened or changed since the submit. */
  readonly changedPositions: readonly TradePosition[];
  /** True when Imperial shows any activity since the submit that may be this order. */
  readonly foundActivity: boolean;
}

/** Allowance for clock differences between this browser and Imperial when comparing position times. */
const POSITION_TIME_ALLOWANCE_MILLISECONDS = 30_000;

/**
 * Summarizes what Imperial shows since the submit. The ticket never decides on its own that an order failed: it
 * shows what it found and lets the trader decide, and it never re-sends.
 */
export function readOrderCheck(check: OrderCheck, submittedAtEpoch: number): OrderCheckFindings {
  const since = submittedAtEpoch - POSITION_TIME_ALLOWANCE_MILLISECONDS;
  const orders = [...check.liveOrders, ...check.recentOrders];
  const changedPositions = check.positions.filter((position) => {
    const changedAt = position.lastActionAt ?? position.openedAt;
    return changedAt !== null && Date.parse(changedAt) >= since;
  });
  return {
    orders,
    changedPositions,
    foundActivity: orders.length > 0 || changedPositions.length > 0,
  };
}

/* Instructions ---------------------------------------------------------------------------------------------- */

/** Decimal places sent for reference prices: the market's own precision plus two, so rounding never moves the band. */
function referencePriceText(price: number, priceDecimals: number): string {
  return numberToDecimalText(price, priceDecimals + 2);
}

export interface OpenInstructionInput {
  readonly draft: OrderDraft;
  readonly symbol: string;
  readonly profileIndex: number;
  readonly slippageBps: number;
  readonly priceDecimals: number;
  readonly preview: TradePreview;
}

/**
 * The market or limit open chop-api will place. A market order's reference price is the quote's estimated fill (the
 * slippage band is measured from it); a limit order's is the quote's mark. Returns null when the draft is incomplete.
 */
export function buildOpenInstruction(input: OpenInstructionInput): OrderInstruction | null {
  const { draft, preview } = input;
  if (draft.orderType !== "market" && draft.orderType !== "limit") {
    return null;
  }
  if (parsePositiveDecimal(draft.collateralText) === null) {
    return null;
  }
  const isLimit = draft.orderType === "limit";
  if (isLimit && parsePositiveDecimal(draft.limitPriceText) === null) {
    return null;
  }
  return {
    kind: isLimit ? "open_limit" : "open_market",
    profileIndex: input.profileIndex,
    symbol: input.symbol,
    slippageBps: input.slippageBps,
    side: draft.side,
    collateralUsd: canonicalDecimalText(draft.collateralText),
    leverage: draft.leverage,
    marketPrice: referencePriceText(
      isLimit ? preview.quote.markPrice : preview.quote.estimatedEntryPrice,
      input.priceDecimals,
    ),
    limitPrice: isLimit ? canonicalDecimalText(draft.limitPriceText) : null,
    quoteId: preview.quote.quoteId,
  };
}

export interface PositionInstructionInput {
  readonly position: TradePosition;
  readonly profileIndex: number;
  readonly slippageBps: number;
}

/** A full market close at the current mark (closeBps 10000 is added by chop-api). */
export function buildCloseInstruction(
  input: PositionInstructionInput & { readonly markPrice: number; readonly priceDecimals: number },
): OrderInstruction {
  return {
    kind: "close_market",
    profileIndex: input.profileIndex,
    symbol: input.position.symbol,
    slippageBps: input.slippageBps,
    positionId: input.position.id,
    marketPrice: referencePriceText(input.markPrice, input.priceDecimals),
  };
}

/** A take profit or stop loss that closes the whole position when it fires. Null when the price is not usable. */
export function buildTriggerInstruction(
  input: PositionInstructionInput & {
    readonly kind: "take_profit" | "stop_loss";
    readonly triggerPriceText: string;
  },
): OrderInstruction | null {
  if (parsePositiveDecimal(input.triggerPriceText) === null) {
    return null;
  }
  return {
    kind: input.kind,
    profileIndex: input.profileIndex,
    symbol: input.position.symbol,
    slippageBps: input.slippageBps,
    positionId: input.position.id,
    triggerPrice: canonicalDecimalText(input.triggerPriceText),
  };
}

/** The prices the trader reviewed, read from a preview, for the comparison at Confirm. */
export function reviewedPricesFromPreview(preview: TradePreview): ReviewedPrices {
  return {
    estimatedEntryPrice: preview.quote.estimatedEntryPrice,
    liquidationPrice: preview.liquidation.available ? preview.liquidation.price : null,
  };
}
