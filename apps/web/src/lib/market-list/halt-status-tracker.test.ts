// File: apps/web/src/lib/market-list/halt-status-tracker.test.ts
// Purpose: checks the halt tracker stays inside chop-api's halt budget: it checks only visible markets, at most two
// at a time and spaced apart, re-checks only after a minute, pauses everything on 503 UPSTREAM_RATE_LIMITED
// or 429 for the Retry-After, keeps earlier answers through failures, marks delisted markets, merges visible sets
// from several reporters, and stops while the tab is hidden.

import { describe, expect, it } from "vitest";
import { ManualClock, settlePromises } from "@/lib/market-data-status/health-test-support";
import { createHaltStatusTracker, HALT_CHECK_TIMING } from "./halt-status-tracker";
import {
  buildHalt,
  createRoutedFetch,
  jsonResponse,
  type PathAnswer,
} from "./market-list-test-support";

function symbolFromPath(path: string): string {
  return decodeURIComponent(path.split("/")[3] ?? "");
}

const answerClear: PathAnswer = (path) =>
  jsonResponse(200, { halt: buildHalt(symbolFromPath(path)) });

function createTestTracker(initialAnswer: PathAnswer = answerClear) {
  const clock = new ManualClock();
  const routedFetch = createRoutedFetch(initialAnswer);
  const tracker = createHaltStatusTracker({
    baseUrl: "http://chop.test",
    fetchImplementation: routedFetch.fetchImplementation,
    timers: clock.timers,
    monotonicNow: clock.now,
    epochNow: () => Date.parse("2026-12-13T14:00:00.000Z") + clock.now(),
  });
  return { clock, tracker, routedFetch };
}

/** Advances in small steps so each answer's follow-up scheduling runs. */
async function advanceInSteps(clock: ManualClock, totalMilliseconds: number): Promise<void> {
  const stepMilliseconds = 250;
  for (let elapsed = 0; elapsed < totalMilliseconds; elapsed += stepMilliseconds) {
    clock.advance(stepMilliseconds);
    await settlePromises();
  }
}

describe("halt status tracker", () => {
  it("checks only visible markets, spaced apart", async () => {
    const { clock, tracker, routedFetch } = createTestTracker();
    tracker.start();
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual([]);

    tracker.setVisibleSymbols("table", ["BTC", "ETH", "SOL"]);
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/BTC/halt"]);
    expect(tracker.getSnapshot().entries.get("BTC")?.state).toBe("known");

    await advanceInSteps(clock, 2 * HALT_CHECK_TIMING.minimumRequestSpacingMilliseconds);
    expect(routedFetch.requestedPaths).toEqual([
      "/v1/markets/BTC/halt",
      "/v1/markets/ETH/halt",
      "/v1/markets/SOL/halt",
    ]);
    tracker.stop();
  });

  it("re-checks a visible market only once its answer is a minute old", async () => {
    const { clock, tracker, routedFetch } = createTestTracker();
    tracker.start();
    tracker.setVisibleSymbols("table", ["BTC"]);
    await settlePromises();
    await advanceInSteps(clock, HALT_CHECK_TIMING.refreshAfterMilliseconds - 1_000);
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/BTC/halt"]);
    await advanceInSteps(clock, 2 * HALT_CHECK_TIMING.sweepIntervalMilliseconds);
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/BTC/halt", "/v1/markets/BTC/halt"]);
    tracker.stop();
  });

  it("never checks a market that scrolled away before its turn", async () => {
    const { clock, tracker, routedFetch } = createTestTracker();
    tracker.start();
    tracker.setVisibleSymbols("table", ["BTC", "ETH"]);
    await settlePromises();
    tracker.setVisibleSymbols("table", ["XAU"]);
    await advanceInSteps(clock, 3_000);
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/BTC/halt", "/v1/markets/XAU/halt"]);
    tracker.stop();
  });

  it("pauses every check when chop-api's halt budget is spent, keeping earlier answers", async () => {
    const { clock, tracker, routedFetch } = createTestTracker();
    tracker.start();
    tracker.setVisibleSymbols("table", ["BTC"]);
    await settlePromises();

    routedFetch.setAnswer(() =>
      jsonResponse(
        503,
        {
          error: {
            code: "UPSTREAM_RATE_LIMITED",
            message: "Halt status is temporarily unavailable",
          },
        },
        { "retry-after": "20" },
      ),
    );
    tracker.setVisibleSymbols("table", ["BTC", "ETH"]);
    await advanceInSteps(clock, 1_000);
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/BTC/halt", "/v1/markets/ETH/halt"]);
    const snapshot = tracker.getSnapshot();
    expect(snapshot.pausedUntilMonotonic).not.toBeNull();
    expect(snapshot.entries.get("ETH")?.state).toBe("unavailable");
    expect(snapshot.entries.get("BTC")?.state).toBe("known");

    // Nothing is sent during the pause.
    await advanceInSteps(clock, 15_000);
    expect(routedFetch.requestedPaths).toHaveLength(2);

    routedFetch.setAnswer(answerClear);
    await advanceInSteps(clock, 6_000);
    expect(routedFetch.requestedPaths.at(-1)).toBe("/v1/markets/ETH/halt");
    expect(tracker.getSnapshot().entries.get("ETH")?.state).toBe("known");
    expect(tracker.getSnapshot().pausedUntilMonotonic).toBeNull();
    tracker.stop();
  });

  it("also pauses on our own 429", async () => {
    const { clock, tracker, routedFetch } = createTestTracker(() =>
      jsonResponse(
        429,
        { error: { code: "RATE_LIMITED", message: "Slow down" } },
        {
          "retry-after": "10",
        },
      ),
    );
    tracker.start();
    tracker.setVisibleSymbols("table", ["BTC", "ETH"]);
    await settlePromises();
    expect(tracker.getSnapshot().pausedUntilMonotonic).toBe(clock.now() + 10_000);
    await advanceInSteps(clock, 5_000);
    expect(routedFetch.requestedPaths).toHaveLength(1);
    tracker.stop();
  });

  it("marks a delisted market and never asks for it again", async () => {
    const { clock, tracker, routedFetch } = createTestTracker(() =>
      jsonResponse(404, { error: { code: "MARKET_NOT_FOUND", message: "not listed" } }),
    );
    tracker.start();
    tracker.setVisibleSymbols("table", ["GONE"]);
    await settlePromises();
    expect(tracker.getSnapshot().entries.get("GONE")?.state).toBe("not_listed");
    await advanceInSteps(clock, 2 * HALT_CHECK_TIMING.refreshAfterMilliseconds);
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/GONE/halt"]);
    tracker.stop();
  });

  it("retries a failed check after 30 s and keeps the earlier answer, marked stale, meanwhile", async () => {
    const { clock, tracker, routedFetch } = createTestTracker();
    tracker.start();
    tracker.setVisibleSymbols("table", ["BTC"]);
    await settlePromises();
    routedFetch.setAnswer(() => jsonResponse(500, {}));
    await advanceInSteps(clock, HALT_CHECK_TIMING.refreshAfterMilliseconds + 5_000);
    expect(routedFetch.requestedPaths).toHaveLength(2);
    // The earlier answer is kept but marked stale, so it is not shown as a current "No halt".
    expect(tracker.getSnapshot().entries.get("BTC")).toMatchObject({
      state: "known",
      halt: { symbol: "BTC", halted: false, stale: true },
    });
    await advanceInSteps(clock, HALT_CHECK_TIMING.retryAfterFailureMilliseconds + 5_000);
    expect(routedFetch.requestedPaths).toHaveLength(3);

    // A successful check replaces the stale answer with a fresh one.
    routedFetch.setAnswer(answerClear);
    await advanceInSteps(clock, HALT_CHECK_TIMING.retryAfterFailureMilliseconds + 5_000);
    expect(tracker.getSnapshot().entries.get("BTC")?.halt?.stale).toBe(false);
    tracker.stop();
  });

  it("checks the union of every reporter's visible markets", async () => {
    const { clock, tracker, routedFetch } = createTestTracker();
    tracker.start();
    tracker.setVisibleSymbols("table", ["BTC"]);
    tracker.setVisibleSymbols("picker", ["BTC", "XAU"]);
    await advanceInSteps(clock, 2_000);
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/BTC/halt", "/v1/markets/XAU/halt"]);
    tracker.stop();
  });

  it("stops checking while the tab is hidden", async () => {
    const { clock, tracker, routedFetch } = createTestTracker();
    tracker.start();
    tracker.setDocumentVisible(false);
    tracker.setVisibleSymbols("table", ["BTC", "ETH"]);
    await advanceInSteps(clock, 5_000);
    expect(routedFetch.requestedPaths).toEqual([]);
    tracker.setDocumentVisible(true);
    await settlePromises();
    expect(routedFetch.requestedPaths).toEqual(["/v1/markets/BTC/halt"]);
    tracker.stop();
  });
});
