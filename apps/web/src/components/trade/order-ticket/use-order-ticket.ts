"use client";

// File: apps/web/src/components/trade/order-ticket/use-order-ticket.ts
// Purpose: the order ticket's controller (T6). It owns every read the ticket needs (the market, its halt status, the
// ticket config with the builder fee status, the profile's margin mode and positions, idle USDC, and the live quote),
// the state machine from lib/trading/order-ticket-state.ts, and the actions: open Review with Imperial's preflight,
// Confirm (re-quote when the quote is older than 18 s, stop on moved prices, then send exactly once), check Imperial
// after an unknown outcome, and close or protect an open position. The view components only render what this returns,
// so the desktop column and the phone sheet show one ticket with one quote refresher.
//
// Double-fill protection: a ref claims the submit synchronously on the first press, the reducer accepts a submit only
// from Review, the order request is never retried, and an unknown outcome leads to a status check before the ticket
// can return to Draft.
//
// Degen ticket: leverage shows the market maximum until the trader picks one, and One tap (off until the trader turns
// it on, and off again after a reload) sends a market open on the first press. One tap still opens Review and waits
// for Imperial's preflight to pass, then presses Confirm itself, so it reuses every guard above. A refusal, an
// unavailable preflight or moved prices leave the Review on screen for the trader to decide.

import { useEffect, useReducer, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useDataChipView } from "@/components/shell/market-data-status-provider";
import type { ChopApiFailure } from "@/lib/chop-api/chop-api-request";
import { readAccountBalances, type AccountBalances } from "@/lib/session/session-api";
import type { SessionSnapshot } from "@/lib/session/session-store";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import {
  checkDraft,
  checkTriggerPrice,
  hasPriceMovedBeyondTolerance,
  parsePositiveDecimal,
  QUOTE_RESUBMIT_AGE_MILLISECONDS,
  ticketMaximumLeverage,
  type DraftCheck,
} from "@/lib/trading/order-ticket-math";
import {
  buildCloseInstruction,
  buildOpenInstruction,
  buildTriggerInstruction,
  INITIAL_TICKET_STATE,
  isOneTapOrder,
  isOrderLocked,
  resolveDraftLeverage,
  reviewedPricesFromPreview,
  ticketReducer,
  type OrderDraft,
  type TicketState,
} from "@/lib/trading/order-ticket-state";
import type { QuoteSnapshot } from "@/lib/trading/quote-refresher";
import {
  fetchMarket,
  fetchMarketHalt,
  fetchOrderCheck,
  fetchTradingAccount,
  fetchTradingConfig,
  sendPreflight,
  submitOrder,
  type MarketHalt,
  type MarketResponse,
  type OrderInstruction,
  type TradePosition,
  type TradePreviewRequest,
  type TradingAccount,
  type TradingConfig,
} from "@/lib/trading/trading-api";
import { usePolledResource, type PolledResource } from "@/lib/trading/use-polled-resource";
import { useMonotonicClock, useQuoteRefresher } from "@/lib/trading/use-quote-refresher";
import { USDC_BASE_UNITS_PER_USDC } from "@/lib/number-format";

/**
 * [Assumption] The ticket trades from profile 0 until the profile switcher arrives with the portfolio (passdown 2.5,
 * ProfileSwitcher). Every request names the profile explicitly, so switching later changes one value.
 */
export const TICKET_PROFILE_INDEX = 0;

/** chop-api serves markets from its cache; the ticket re-reads the mark and limits this often. */
const MARKET_POLL_MILLISECONDS = 5_000;
/** Halts are budgeted on chop-api (240 a minute across all users) and cached; this is often enough for a banner. */
const HALT_POLL_MILLISECONDS = 15_000;
/** Positions change through this ticket (refreshed after each order) or elsewhere; a slow poll catches the rest. */
const ACCOUNT_POLL_MILLISECONDS = 30_000;

/** Why Review is disabled, shown inline next to the button (passdown 2.4 b). */
export type ReviewBlock =
  | { readonly kind: "stale_prices"; readonly ageText: string | null }
  | { readonly kind: "halted" }
  | { readonly kind: "no_price" }
  | { readonly kind: "market_data_unavailable" }
  /** Opens only: the profile is cross margin (or its mode is unreadable), which T6 does not open on. */
  | { readonly kind: "cross_margin" };

export interface OrderTicketController {
  readonly symbol: string;
  readonly profileIndex: number;
  readonly session: SessionSnapshot;
  readonly isSignedIn: boolean;
  readonly market: PolledResource<MarketResponse>;
  readonly halt: MarketHalt | null;
  readonly config: TradingConfig | null;
  readonly account: PolledResource<TradingAccount>;
  readonly positions: readonly TradePosition[];
  readonly selectedPosition: TradePosition | null;
  readonly balances: PolledResource<AccountBalances>;
  /** Idle USDC in the ticket's profile; null when unknown. */
  readonly availableUsd: number | null;
  readonly state: TicketState;
  readonly quote: QuoteSnapshot;
  readonly monotonicNow: number;
  readonly slippageBps: number;
  /** The trader's leverage cap (Calm Guardrails); from chop-api config until guardrail preferences exist (T7). */
  readonly leverageCap: number;
  /** The market's maximum, floored to one decimal. */
  readonly maximumLeverage: number;
  readonly draftCheck: DraftCheck | null;
  readonly triggerError: string | null;
  readonly reviewBlock: ReviewBlock | null;
  readonly isAboveCap: boolean;
  /** The primary action's state in Draft. */
  readonly canReview: boolean;
  readonly isConfirming: boolean;
  /** One tap: a market open is sent on the first press once Imperial's preflight passes. Off by default. */
  readonly isOneTapEnabled: boolean;
  /** True when the current draft would be sent by one press (One tap is on and the order is a market open). */
  readonly isOneTapActive: boolean;
  readonly setOneTapEnabled: (isEnabled: boolean) => void;
  readonly edit: (changes: Partial<OrderDraft>) => void;
  readonly openReview: () => void;
  /** The primary action while One tap is active: opens Review and confirms it as soon as the preflight passes. */
  readonly sendWithOneTap: () => void;
  readonly openCloseReview: (position: TradePosition) => void;
  readonly confirm: () => void;
  readonly backToDraft: () => void;
  readonly checkAgain: () => void;
  readonly dismissResult: () => void;
  readonly retryQuote: () => void;
  readonly connect: () => void;
}

function sessionIdentityOf(session: SessionSnapshot): string {
  return session.status === "signed_out" ? "signed_out" : `${session.status}:${session.wallet}`;
}

function failureMessage(failure: ChopApiFailure): string {
  return failure.message;
}

export function useOrderTicket(symbol: string): OrderTicketController {
  const { session, openConnect } = useAuth();
  const dataChip = useDataChipView();
  const isSignedIn = session.status === "signed_in";
  const wallet = session.status === "signed_out" ? null : session.wallet;
  const sessionIdentity = sessionIdentityOf(session);

  const [storedState, dispatch] = useReducer(ticketReducer, INITIAL_TICKET_STATE);
  const [accountRefreshToken, setAccountRefreshToken] = useState(0);
  const [isConfirming, setIsConfirming] = useState(false);
  // Held in memory only, like the session: a reload or a new tab starts with One tap off.
  const [isOneTapEnabled, setOneTapEnabled] = useState(false);
  // The Review a one-tap press opened. Confirm is pressed for that Review only, and only once.
  const oneTapReviewGenerationRef = useRef<number | null>(null);
  // The latest confirm, so the one-tap effect calls the one that sees the passed preflight.
  const confirmRef = useRef<() => void>(() => undefined);
  // Claimed synchronously on Confirm so a second press can never start a second order.
  const submitClaimRef = useRef<string | null>(null);
  // Each Review gets a number; a preflight answer for an older Review is ignored.
  const reviewGenerationRef = useRef(0);

  const market = usePolledResource({
    key: symbol,
    read: (signal) => fetchMarket(symbol, signal),
    intervalMilliseconds: MARKET_POLL_MILLISECONDS,
  });
  const haltResource = usePolledResource({
    key: symbol,
    read: (signal) => fetchMarketHalt(symbol, signal),
    intervalMilliseconds: HALT_POLL_MILLISECONDS,
  });
  const configResource = usePolledResource({
    key: "trading-config",
    read: (signal) => fetchTradingConfig(signal),
    intervalMilliseconds: null,
  });
  const signedInKey = isSignedIn && wallet !== null ? `${wallet}:${symbol}` : null;
  const account = usePolledResource({
    key: signedInKey,
    read: (signal) => fetchTradingAccount(symbol, TICKET_PROFILE_INDEX, signal),
    intervalMilliseconds: ACCOUNT_POLL_MILLISECONDS,
    refreshToken: accountRefreshToken,
  });
  const balances = usePolledResource({
    key: isSignedIn ? wallet : null,
    read: (signal) => readAccountBalances(signal),
    intervalMilliseconds: null,
    refreshToken: accountRefreshToken,
  });

  const marketView = market.data?.market ?? null;
  const config = configResource.data;
  const halt = haltResource.data;
  const maximumLeverage = marketView === null ? 1 : ticketMaximumLeverage(marketView.maxLeverage);
  // Everything below reads this draft: the stored one with the market maximum standing in until leverage is chosen.
  const draft = resolveDraftLeverage(
    storedState.draft,
    marketView === null ? null : maximumLeverage,
  );
  const { phase } = storedState;
  const state: TicketState = { draft, phase };

  const positions = (account.data?.positions ?? []).filter(
    (position) => position.side !== "unknown",
  );
  const selectedPosition =
    positions.find((position) => position.id === draft.selectedPositionId) ?? positions[0] ?? null;

  // The ticket opens on isolated profiles only. Cross profiles need the Cross leverage setting and seat netting,
  // which T6 does not send, so opens there are blocked here and refused by chop-api. Unknown until the account loads.
  const marginMode = account.data?.profile.marginMode ?? null;
  const isOpenBlockedByMarginMode = marginMode !== null && marginMode !== "isolated";

  // What an isolated open can use: the profile's idle USDC plus the Armada balance Imperial draws first
  // (`drawableUsd`, spec MobileCreateOrderRequest.collateralAmount). An unreadable Armada balance counts as zero,
  // which can only understate what is available; Imperial's preflight remains the final word.
  const availableUsd = (() => {
    const profile = balances.data?.profiles.find(
      (entry) => entry.profileIndex === TICKET_PROFILE_INDEX,
    );
    if (balances.data === null) {
      return null;
    }
    const idleProfileUsd = (profile?.usdcBaseUnits ?? 0) / USDC_BASE_UNITS_PER_USDC;
    const armadaDrawableUsd = account.data?.openFunding.armadaDrawableUsd ?? 0;
    return idleProfileUsd + armadaDrawableUsd;
  })();

  const slippageBps = draft.slippageBps ?? config?.defaults.slippageBps ?? 100;
  // No cap is assumed while the config is loading; chop-api's default is "no cap" unless the operator sets one.
  const leverageCap = config?.defaults.leverageCap ?? Number.POSITIVE_INFINITY;
  const isOpenOrder = draft.orderType === "market" || draft.orderType === "limit";
  const isAboveCap = isOpenOrder && draft.leverage > leverageCap;

  const draftCheck =
    marketView === null || !isOpenOrder
      ? null
      : checkDraft({
          symbol,
          orderType: draft.orderType === "limit" ? "limit" : "market",
          collateralText: draft.collateralText,
          leverage: draft.leverage,
          limitPriceText: draft.limitPriceText,
          marketMaximumLeverage: marketView.maxLeverage,
          marketMinimumOrderUsd: marketView.minOrderUsd,
          marketReduceOnly: marketView.reduceOnly,
          availableUsd: isSignedIn ? availableUsd : null,
        });

  const triggerError =
    (draft.orderType === "take_profit" || draft.orderType === "stop_loss") &&
    selectedPosition !== null
      ? checkTriggerPrice({
          kind: draft.orderType,
          positionSide: selectedPosition.side === "short" ? "short" : "long",
          triggerPriceText: draft.triggerPriceText,
          markPrice: marketView?.markPrice ?? null,
          liquidationPrice: selectedPosition.liquidationPrice,
        })
      : null;

  // The draft to price. A new object each render; the quote refresher compares requests by key.
  const previewRequest: TradePreviewRequest | null = (() => {
    if (
      !isOpenOrder ||
      isOpenBlockedByMarginMode ||
      draftCheck === null ||
      !draftCheck.isComplete ||
      draftCheck.leverageError !== null ||
      draftCheck.marketError !== null
    ) {
      return null;
    }
    return {
      profileIndex: TICKET_PROFILE_INDEX,
      symbol,
      side: draft.side,
      orderType: draft.orderType === "limit" ? "limit" : "market",
      collateralUsd: draft.collateralText,
      leverage: draft.leverage,
      limitPrice: draft.orderType === "limit" ? draft.limitPriceText : null,
    };
  })();

  const { snapshot: quote, refreshNow } = useQuoteRefresher(previewRequest, sessionIdentity);
  const monotonicNow = useMonotonicClock();

  // A market or limit order is blocked while prices are stale, the market is halted, or no mark is known; an open
  // is also blocked on a profile that is not isolated margin.
  const reviewBlock: ReviewBlock | null = (() => {
    if (marketView === null) {
      return { kind: "market_data_unavailable" };
    }
    if (dataChip.state === "delayed" || dataChip.state === "offline") {
      return { kind: "stale_prices", ageText: dataChip.priceAgeText };
    }
    // A warehoused halt keeps the market tradable (Imperial's halt status); any other halt stops new orders.
    if (halt?.halted === true && !halt.warehoused) {
      return { kind: "halted" };
    }
    if (marketView.markPrice === null) {
      return { kind: "no_price" };
    }
    if (isOpenOrder && isOpenBlockedByMarginMode) {
      return { kind: "cross_margin" };
    }
    return null;
  })();

  const quoteIsUsable =
    quote.status === "ready" || (quote.status === "loading" && quote.current !== null);
  const openAvailabilityBlocked =
    quote.current?.preview.availability.checked === true &&
    !quote.current.preview.availability.available;

  const canReview = (() => {
    if (!isSignedIn || reviewBlock !== null || phase.name !== "draft") {
      return false;
    }
    if (isOpenOrder) {
      return (
        draftCheck?.isValid === true &&
        quoteIsUsable &&
        quote.current !== null &&
        !openAvailabilityBlocked &&
        (!isAboveCap || draft.proceedAboveCap)
      );
    }
    return (
      selectedPosition !== null &&
      parsePositiveDecimal(draft.triggerPriceText) !== null &&
      triggerError === null
    );
  })();

  const runPreflight = (instruction: OrderInstruction) => {
    reviewGenerationRef.current += 1;
    const generation = reviewGenerationRef.current;
    void sendPreflight(instruction).then((result) => {
      if (generation !== reviewGenerationRef.current) {
        return;
      }
      if (result === null) {
        dispatch({
          type: "preflight_settled",
          preflight: { status: "unavailable", message: ORDER_TICKET_COPY.preflightUnavailable },
        });
      } else if (result.ok) {
        dispatch({
          type: "preflight_settled",
          preflight: result.data.ok
            ? { status: "passed" }
            : { status: "refused", refusal: result.data.refusal },
        });
      } else {
        // A 400 from chop-api's own checks (for example a trigger on the wrong side) is a refusal in plain words.
        const isChopApiRefusal = result.failure.kind === "http" && result.failure.status === 400;
        dispatch({
          type: "preflight_settled",
          preflight: isChopApiRefusal
            ? {
                status: "refused",
                refusal: {
                  message: result.failure.message,
                  code: result.failure.code,
                  details: null,
                },
              }
            : { status: "unavailable", message: ORDER_TICKET_COPY.preflightUnavailable },
        });
      }
    });
  };

  /** Opens Review for the current draft and starts Imperial's preflight. Returns whether a Review opened. */
  const beginReview = (): boolean => {
    if (!canReview || marketView === null) {
      return false;
    }
    let instruction: OrderInstruction | null = null;
    let reviewedPrices = null;
    if (isOpenOrder) {
      const preview = quote.current?.preview;
      if (preview === undefined) {
        return false;
      }
      instruction = buildOpenInstruction({
        draft,
        symbol,
        profileIndex: TICKET_PROFILE_INDEX,
        slippageBps,
        priceDecimals: marketView.priceDecimals,
        preview,
      });
      reviewedPrices = reviewedPricesFromPreview(preview);
    } else if (selectedPosition !== null) {
      instruction = buildTriggerInstruction({
        kind: draft.orderType,
        position: selectedPosition,
        profileIndex: TICKET_PROFILE_INDEX,
        slippageBps,
        triggerPriceText: draft.triggerPriceText,
      });
    }
    if (instruction === null) {
      return false;
    }
    dispatch({ type: "review_opened", instruction, reviewedPrices });
    runPreflight(instruction);
    return true;
  };

  const openReview = () => {
    beginReview();
  };

  const isOneTapActive = isOneTapEnabled && isOneTapOrder(draft);

  const changeOneTapEnabled = (isEnabled: boolean) => {
    // Turning One tap off also withdraws a press that is still waiting on the preflight.
    if (!isEnabled) {
      oneTapReviewGenerationRef.current = null;
    }
    setOneTapEnabled(isEnabled);
  };

  const sendWithOneTap = () => {
    if (!isOneTapActive) {
      beginReview();
      return;
    }
    if (beginReview()) {
      // runPreflight has just numbered this Review; Confirm is pressed for this number only.
      oneTapReviewGenerationRef.current = reviewGenerationRef.current;
    }
  };

  const openCloseReview = (position: TradePosition) => {
    const markPrice = marketView?.markPrice ?? null;
    if (!isSignedIn || phase.name !== "draft" || marketView === null || markPrice === null) {
      return;
    }
    const instruction = buildCloseInstruction({
      position,
      profileIndex: TICKET_PROFILE_INDEX,
      slippageBps,
      markPrice,
      priceDecimals: marketView.priceDecimals,
    });
    dispatch({ type: "review_opened", instruction, reviewedPrices: null });
    runPreflight(instruction);
  };

  const confirm = () => {
    if (phase.name !== "review" || submitClaimRef.current !== null || marketView === null) {
      return;
    }
    if (phase.preflight.status === "refused" || phase.preflight.status === "checking") {
      return;
    }
    const claim = crypto.randomUUID();
    submitClaimRef.current = claim;
    setIsConfirming(true);
    const reviewPhase = phase;
    // The Review this Confirm belongs to. Leaving or editing the Review bumps the number, and the order is then
    // never sent, even if a quote refresh was already in flight.
    const confirmedReviewGeneration = reviewGenerationRef.current;
    const isReviewStillCurrent = () => confirmedReviewGeneration === reviewGenerationRef.current;

    void (async () => {
      try {
        let instruction: OrderInstruction | null = reviewPhase.instruction;
        if (instruction.kind === "open_market" || instruction.kind === "open_limit") {
          // Spec v1 3.2: a quote older than 18 s is replaced before submit.
          let current = quote.current;
          if (
            current === null ||
            performance.now() - current.receivedAtMonotonic > QUOTE_RESUBMIT_AGE_MILLISECONDS
          ) {
            current = (await refreshNow()).current;
          }
          if (current === null || !isReviewStillCurrent()) {
            return;
          }
          const freshPrices = reviewedPricesFromPreview(current.preview);
          const reviewed = reviewPhase.reviewedPrices;
          if (
            reviewed !== null &&
            (hasPriceMovedBeyondTolerance(
              reviewed.estimatedEntryPrice,
              freshPrices.estimatedEntryPrice,
              slippageBps,
            ) ||
              hasPriceMovedBeyondTolerance(
                reviewed.liquidationPrice,
                freshPrices.liquidationPrice,
                slippageBps,
              ))
          ) {
            dispatch({ type: "prices_changed", reviewedPrices: freshPrices });
            return;
          }
          instruction = buildOpenInstruction({
            draft,
            symbol,
            profileIndex: TICKET_PROFILE_INDEX,
            slippageBps,
            priceDecimals: marketView.priceDecimals,
            preview: current.preview,
          });
        } else if (instruction.kind === "close_market" && marketView.markPrice !== null) {
          // A close is measured against the mark at the moment of Confirm, not when Review opened.
          const closingPositionId = instruction.positionId;
          const position = positions.find((candidate) => candidate.id === closingPositionId);
          if (position !== undefined) {
            instruction = buildCloseInstruction({
              position,
              profileIndex: TICKET_PROFILE_INDEX,
              slippageBps,
              markPrice: marketView.markPrice,
              priceDecimals: marketView.priceDecimals,
            });
          }
        }
        if (instruction === null || !isReviewStillCurrent()) {
          return;
        }
        const clientOrderId = crypto.randomUUID();
        dispatch({
          type: "submit_started",
          instruction,
          clientOrderId,
          submittedAtEpoch: Date.now(),
        });
        // Sent once. There is no retry path: an unknown outcome is checked, never re-sent.
        const submission = await submitOrder(instruction, clientOrderId);
        dispatch({ type: "submit_settled", clientOrderId, submission });
        setAccountRefreshToken((token) => token + 1);
      } finally {
        if (submitClaimRef.current === claim) {
          submitClaimRef.current = null;
        }
        setIsConfirming(false);
      }
    })();
  };

  useEffect(() => {
    confirmRef.current = confirm;
  });

  // One tap: once Imperial's preflight passes for the Review a one-tap press opened, press Confirm once. A refused
  // or unavailable preflight, moved prices, an edit or leaving the Review never reach this, so the trader decides.
  const isReviewReadyToConfirm =
    phase.name === "review" && phase.preflight.status === "passed" && !phase.pricesChanged;
  useEffect(() => {
    if (
      !isReviewReadyToConfirm ||
      oneTapReviewGenerationRef.current === null ||
      oneTapReviewGenerationRef.current !== reviewGenerationRef.current
    ) {
      return;
    }
    oneTapReviewGenerationRef.current = null;
    confirmRef.current();
  }, [isReviewReadyToConfirm]);

  // After an unknown outcome, read Imperial at once; the trader can check again.
  const runOrderCheck = () => {
    if (phase.name !== "checking") {
      return;
    }
    const { submittedAtEpoch } = phase;
    dispatch({ type: "check_started" });
    void fetchOrderCheck(symbol, TICKET_PROFILE_INDEX, submittedAtEpoch).then((result) => {
      if (result === null) {
        dispatch({ type: "check_failed", message: ORDER_TICKET_COPY.checkFailed });
      } else if (result.ok) {
        dispatch({ type: "check_settled", check: result.data });
      } else {
        dispatch({
          type: "check_failed",
          message: `${ORDER_TICKET_COPY.checkFailed} ${failureMessage(result.failure)}`,
        });
      }
    });
  };

  const isAwaitingFirstCheck = phase.name === "checking" && phase.check.status === "loading";
  const checkSubmittedAt = phase.name === "checking" ? phase.submittedAtEpoch : null;
  useEffect(() => {
    if (!isAwaitingFirstCheck || checkSubmittedAt === null) {
      return;
    }
    let isCurrent = true;
    void fetchOrderCheck(symbol, TICKET_PROFILE_INDEX, checkSubmittedAt).then((result) => {
      if (!isCurrent) {
        return;
      }
      if (result === null) {
        dispatch({ type: "check_failed", message: ORDER_TICKET_COPY.checkFailed });
      } else if (result.ok) {
        dispatch({ type: "check_settled", check: result.data });
      } else {
        dispatch({
          type: "check_failed",
          message: `${ORDER_TICKET_COPY.checkFailed} ${failureMessage(result.failure)}`,
        });
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [isAwaitingFirstCheck, checkSubmittedAt, symbol]);

  const edit = (changes: Partial<OrderDraft>) => {
    // Edits are refused while Confirm holds its claim; otherwise any edit retires the open Review.
    if (submitClaimRef.current !== null) {
      return;
    }
    reviewGenerationRef.current += 1;
    dispatch({ type: "edit", changes });
  };

  const backToDraft = () => {
    // While Confirm is working (re-quoting or sending), the Review cannot be left.
    if (submitClaimRef.current !== null) {
      return;
    }
    reviewGenerationRef.current += 1;
    dispatch({ type: "back_to_draft" });
  };

  const dismissResult = () => {
    dispatch({ type: "result_dismissed" });
  };

  const retryQuote = () => {
    void refreshNow();
  };

  return {
    symbol,
    profileIndex: TICKET_PROFILE_INDEX,
    session,
    isSignedIn,
    market,
    halt,
    config,
    account,
    positions,
    selectedPosition,
    balances,
    availableUsd,
    state,
    quote,
    monotonicNow,
    slippageBps,
    leverageCap,
    maximumLeverage,
    draftCheck,
    triggerError,
    reviewBlock,
    isAboveCap,
    canReview,
    isConfirming: isConfirming || isOrderLocked(phase),
    isOneTapEnabled,
    isOneTapActive,
    setOneTapEnabled: changeOneTapEnabled,
    edit,
    openReview,
    sendWithOneTap,
    openCloseReview,
    confirm,
    backToDraft,
    checkAgain: runOrderCheck,
    dismissResult,
    retryQuote,
    connect: openConnect,
  };
}
