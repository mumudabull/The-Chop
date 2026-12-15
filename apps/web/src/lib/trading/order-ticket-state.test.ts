// File: apps/web/src/lib/trading/order-ticket-state.test.ts
// Purpose: unit tests for the order ticket's state machine and instruction builders: Draft to Review to Submitting to
// Result, a refused preflight blocking Confirm, unknown outcomes leading to a check that must complete before the
// ticket can return to Draft, inputs locked while an order is in flight, stale answers ignored, and the exact bodies
// built for market, limit, close and trigger orders.

import { describe, expect, it } from "vitest";
import {
  buildCloseInstruction,
  buildOpenInstruction,
  buildTriggerInstruction,
  INITIAL_TICKET_STATE,
  isOneTapOrder,
  isOrderLocked,
  readOrderCheck,
  resolveDraftLeverage,
  ticketReducer,
  type TicketAction,
  type TicketState,
} from "./order-ticket-state";
import type { OrderInstruction, TradePosition } from "./trading-api";
import { buildOrderCheckBody, buildPreviewBody } from "./trading-test-fixtures";

const OPEN_INSTRUCTION: OrderInstruction = {
  kind: "open_market",
  profileIndex: 0,
  symbol: "SOL",
  slippageBps: 100,
  side: "long",
  collateralUsd: "100",
  leverage: 2,
  marketPrice: "140.27",
  limitPrice: null,
  quoteId: "q-test-1",
};

const POSITION: TradePosition = {
  id: "pos-1",
  symbol: "SOL",
  side: "long",
  profileIndex: 0,
  sizeUsd: 200,
  entryPrice: 140,
  markPrice: 141,
  liquidationPrice: 71,
  collateralUsd: 100,
  openedAt: "2026-12-13T15:00:00.000Z",
  lastActionAt: "2026-12-13T15:00:00.000Z",
};

function run(
  actions: readonly TicketAction[],
  start: TicketState = INITIAL_TICKET_STATE,
): TicketState {
  return actions.reduce(ticketReducer, start);
}

const OPEN_REVIEW: TicketAction = {
  type: "review_opened",
  instruction: OPEN_INSTRUCTION,
  reviewedPrices: { estimatedEntryPrice: 140.27, liquidationPrice: 71.4 },
};

const SUBMIT: TicketAction = {
  type: "submit_started",
  instruction: OPEN_INSTRUCTION,
  clientOrderId: "11111111-1111-4111-8111-111111111111",
  submittedAtEpoch: Date.parse("2026-12-13T16:00:00.000Z"),
};

describe("ticketReducer", () => {
  it("moves from Draft through Review and Submitting to an accepted Result", () => {
    const state = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "passed" } },
      SUBMIT,
      {
        type: "submit_settled",
        clientOrderId: "11111111-1111-4111-8111-111111111111",
        submission: {
          kind: "answered",
          result: {
            outcome: "accepted",
            kind: "open_market",
            symbol: "SOL",
            resting: false,
            orderPda: "pda",
            signature: "sig",
            duplicate: false,
            closeFill: null,
            builderFeeBps: null,
            submittedAt: "2026-12-13T16:00:00.000Z",
          },
        },
      },
    ]);
    expect(state.phase.name).toBe("result");
    expect(state.phase.name === "result" && state.phase.outcome.kind).toBe("accepted");
  });

  it("does not submit while the preflight is still checking or refused", () => {
    const checking = run([OPEN_REVIEW, SUBMIT]);
    expect(checking.phase.name).toBe("review");
    const refused = run([
      OPEN_REVIEW,
      {
        type: "preflight_settled",
        preflight: {
          status: "refused",
          refusal: { message: "Insufficient collateral", code: "X", details: null },
        },
      },
      SUBMIT,
    ]);
    expect(refused.phase.name).toBe("review");
  });

  it("allows submit when the preflight could not run (it is advisory)", () => {
    const state = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "unavailable", message: "x" } },
      SUBMIT,
    ]);
    expect(state.phase.name).toBe("submitting");
  });

  it("ignores a second submit while one is in flight", () => {
    const first = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "passed" } },
      SUBMIT,
    ]);
    const second = ticketReducer(first, {
      ...SUBMIT,
      clientOrderId: "22222222-2222-4222-8222-222222222222",
    });
    expect(second).toBe(first);
    expect(isOrderLocked(second.phase)).toBe(true);
  });

  it("locks the inputs while submitting", () => {
    const submitting = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "passed" } },
      SUBMIT,
    ]);
    const edited = ticketReducer(submitting, { type: "edit", changes: { collateralText: "999" } });
    expect(edited).toBe(submitting);
  });

  it("goes to Checking on an unknown outcome and stays until Imperial has been read", () => {
    const checking = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "passed" } },
      SUBMIT,
      {
        type: "submit_settled",
        clientOrderId: "11111111-1111-4111-8111-111111111111",
        submission: {
          kind: "unknown",
          failure: {
            kind: "network",
            status: null,
            code: "NETWORK_ERROR",
            message: "x",
            retryAfterSeconds: null,
          },
        },
      },
    ]);
    expect(checking.phase.name).toBe("checking");
    expect(checking.phase.name === "checking" && checking.phase.reason).toBe("no_answer");
    // Cannot leave before a check has completed.
    expect(ticketReducer(checking, { type: "result_dismissed" })).toBe(checking);
    expect(ticketReducer(checking, { type: "check_failed", message: "down" }).phase.name).toBe(
      "checking",
    );
    const checked = ticketReducer(checking, {
      type: "check_settled",
      check: buildOrderCheckBody(),
    });
    expect(ticketReducer(checked, { type: "result_dismissed" }).phase.name).toBe("draft");
  });

  it("keeps Imperial's message when it could not confirm the outcome", () => {
    const state = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "passed" } },
      SUBMIT,
      {
        type: "submit_settled",
        clientOrderId: "11111111-1111-4111-8111-111111111111",
        submission: {
          kind: "answered",
          result: {
            outcome: "unknown",
            reason: "imperial_unconfirmed",
            message: "Submission pending",
            submittedAt: "2026-12-13T16:00:00.000Z",
          },
        },
      },
    ]);
    expect(state.phase.name === "checking" && state.phase.imperialMessage).toBe(
      "Submission pending",
    );
  });

  it("ignores an answer for a different submit", () => {
    const submitting = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "passed" } },
      SUBMIT,
    ]);
    const state = ticketReducer(submitting, {
      type: "submit_settled",
      clientOrderId: "33333333-3333-4333-8333-333333333333",
      submission: { kind: "signed_out" },
    });
    expect(state).toBe(submitting);
  });

  it("keeps the draft through a refusal and returns to Draft with it", () => {
    const edited = ticketReducer(INITIAL_TICKET_STATE, {
      type: "edit",
      changes: { collateralText: "100" },
    });
    const refused = run(
      [
        OPEN_REVIEW,
        { type: "preflight_settled", preflight: { status: "passed" } },
        SUBMIT,
        {
          type: "submit_settled",
          clientOrderId: "11111111-1111-4111-8111-111111111111",
          submission: {
            kind: "answered",
            result: {
              outcome: "refused",
              refusal: { message: "Market closed", code: null, details: null },
              submittedAt: "2026-12-13T16:00:00.000Z",
            },
          },
        },
      ],
      edited,
    );
    expect(refused.phase.name).toBe("result");
    const back = ticketReducer(refused, { type: "result_dismissed" });
    expect(back.phase.name).toBe("draft");
    expect(back.draft.collateralText).toBe("100");
  });

  it("returns to Draft when an input changes during Review", () => {
    const state = run([OPEN_REVIEW, { type: "edit", changes: { leverage: 3 } }]);
    expect(state.phase.name).toBe("draft");
  });

  it("asks again for consent above the cap when leverage changes", () => {
    const consented = run([{ type: "edit", changes: { leverage: 15, proceedAboveCap: true } }]);
    expect(consented.draft.proceedAboveCap).toBe(true);
    expect(
      ticketReducer(consented, { type: "edit", changes: { leverage: 16 } }).draft.proceedAboveCap,
    ).toBe(false);
  });

  it("ignores a late preflight answer after leaving Review", () => {
    const state = run([
      OPEN_REVIEW,
      { type: "back_to_draft" },
      { type: "preflight_settled", preflight: { status: "passed" } },
    ]);
    expect(state.phase.name).toBe("draft");
  });

  it("marks changed prices for one more look", () => {
    const state = run([
      OPEN_REVIEW,
      { type: "preflight_settled", preflight: { status: "passed" } },
      {
        type: "prices_changed",
        reviewedPrices: { estimatedEntryPrice: 141, liquidationPrice: 72 },
      },
    ]);
    expect(state.phase.name === "review" && state.phase.pricesChanged).toBe(true);
  });
});

describe("readOrderCheck", () => {
  const submittedAt = Date.parse("2026-12-13T16:00:00.000Z");

  it("finds orders and positions changed since the submit", () => {
    const findings = readOrderCheck(
      buildOrderCheckBody({
        recentOrders: [
          {
            orderPda: "pda",
            side: "long",
            orderType: "market",
            action: "increase",
            sizeUsd: 200,
            status: "filled",
            createdAt: "2026-12-13T16:00:01.000Z",
            filledSizeUsd: 200,
            averageFillPrice: 140.3,
            statusReason: null,
          },
        ],
        positions: [{ ...POSITION, lastActionAt: "2026-12-13T16:00:02.000Z" }],
      }),
      submittedAt,
    );
    expect(findings.foundActivity).toBe(true);
    expect(findings.orders).toHaveLength(1);
    expect(findings.changedPositions).toHaveLength(1);
  });

  it("reports nothing when Imperial shows no activity since the submit", () => {
    const findings = readOrderCheck(buildOrderCheckBody({ positions: [POSITION] }), submittedAt);
    expect(findings.foundActivity).toBe(false);
  });
});

describe("instruction builders", () => {
  it("sends a market order at the quote's estimated fill with its quoteId", () => {
    const instruction = buildOpenInstruction({
      draft: { ...INITIAL_TICKET_STATE.draft, collateralText: "100.", leverage: 2 },
      symbol: "SOL",
      profileIndex: 0,
      slippageBps: 50,
      priceDecimals: 3,
      preview: buildPreviewBody(),
    });
    expect(instruction).toEqual({
      kind: "open_market",
      profileIndex: 0,
      symbol: "SOL",
      slippageBps: 50,
      side: "long",
      collateralUsd: "100",
      leverage: 2,
      marketPrice: "140.27",
      limitPrice: null,
      quoteId: "q-test-1",
    });
  });

  it("sends a limit order with its limit price and the mark as reference", () => {
    const instruction = buildOpenInstruction({
      draft: {
        ...INITIAL_TICKET_STATE.draft,
        orderType: "limit",
        side: "short",
        collateralText: "50",
        limitPriceText: "150.50",
      },
      symbol: "SOL",
      profileIndex: 0,
      slippageBps: 100,
      priceDecimals: 3,
      preview: buildPreviewBody(),
    });
    expect(instruction).toMatchObject({
      kind: "open_limit",
      side: "short",
      limitPrice: "150.5",
      marketPrice: "140.25",
    });
  });

  it("builds nothing for an incomplete draft", () => {
    expect(
      buildOpenInstruction({
        draft: INITIAL_TICKET_STATE.draft,
        symbol: "SOL",
        profileIndex: 0,
        slippageBps: 100,
        priceDecimals: 3,
        preview: buildPreviewBody(),
      }),
    ).toBeNull();
  });

  it("closes the whole position at the mark", () => {
    expect(
      buildCloseInstruction({
        position: POSITION,
        profileIndex: 0,
        slippageBps: 100,
        markPrice: 141.2345,
        priceDecimals: 2,
      }),
    ).toEqual({
      kind: "close_market",
      profileIndex: 0,
      symbol: "SOL",
      slippageBps: 100,
      positionId: "pos-1",
      marketPrice: "141.2345",
    });
  });

  it("builds a take profit on the position", () => {
    expect(
      buildTriggerInstruction({
        kind: "take_profit",
        position: POSITION,
        profileIndex: 0,
        slippageBps: 100,
        triggerPriceText: "160.0",
      }),
    ).toMatchObject({ kind: "take_profit", positionId: "pos-1", triggerPrice: "160" });
  });
});

describe("degen defaults", () => {
  it("shows the market maximum until the trader picks a leverage", () => {
    const untouched = INITIAL_TICKET_STATE.draft;
    expect(untouched.hasChosenLeverage).toBe(false);
    expect(resolveDraftLeverage(untouched, 232.4).leverage).toBe(232.4);
    // No market loaded yet: the stored leverage stands in and nothing is invented.
    expect(resolveDraftLeverage(untouched, null)).toBe(untouched);
  });

  it("keeps the trader's own leverage once chosen, including after other edits", () => {
    const chosen = run([{ type: "edit", changes: { leverage: 25 } }]);
    expect(chosen.draft.hasChosenLeverage).toBe(true);
    expect(resolveDraftLeverage(chosen.draft, 232.4).leverage).toBe(25);
    const afterCollateral = ticketReducer(chosen, {
      type: "edit",
      changes: { collateralText: "50" },
    });
    expect(resolveDraftLeverage(afterCollateral.draft, 232.4).leverage).toBe(25);
  });

  it("does not treat a collateral or side edit as a leverage choice", () => {
    const edited = run([{ type: "edit", changes: { collateralText: "40", side: "short" } }]);
    expect(edited.draft.hasChosenLeverage).toBe(false);
    expect(resolveDraftLeverage(edited.draft, 99).leverage).toBe(99);
  });

  it("allows one tap for market opens only", () => {
    const draft = INITIAL_TICKET_STATE.draft;
    expect(isOneTapOrder({ ...draft, orderType: "market" })).toBe(true);
    for (const orderType of ["limit", "take_profit", "stop_loss"] as const) {
      expect(isOneTapOrder({ ...draft, orderType })).toBe(false);
    }
  });
});
