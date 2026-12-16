// File: apps/web/src/lib/trading/quote-refresher.test.ts
// Purpose: unit tests for the quote refresher's schedule: 300 ms debounce, a refresh 15 s after each quote, no requests
// while the tab is hidden, an immediate refresh on return when due, Retry-After on 429, automatic retry only for
// transient failures, the countdown placed on the browser's clock, and refreshNow sharing one request.

import { describe, expect, it, vi } from "vitest";
import type { ChopApiResult } from "../chop-api/chop-api-request";
import { ManualClock, settlePromises } from "../market-data-status/health-test-support";
import { QUOTE_TIMING, QuoteRefresher } from "./quote-refresher";
import type { TradePreview, TradePreviewRequest } from "./trading-api";
import { buildPreviewBody } from "./trading-test-fixtures";

const REQUEST: TradePreviewRequest = {
  profileIndex: 0,
  symbol: "SOL",
  side: "long",
  orderType: "market",
  collateralUsd: "100",
  leverage: 2,
  limitPrice: null,
};

type FetchPreview = (
  request: TradePreviewRequest,
  signal: AbortSignal,
) => Promise<ChopApiResult<TradePreview> | null>;

function setup(answer: FetchPreview) {
  const clock = new ManualClock();
  const fetchPreview = vi.fn(answer);
  const refresher = new QuoteRefresher({
    fetchPreview,
    timers: clock.timers,
    monotonicNow: clock.now,
  });
  return { clock, fetchPreview, refresher };
}

const OK: FetchPreview = () => Promise.resolve({ ok: true, data: buildPreviewBody() });

describe("QuoteRefresher", () => {
  it("waits 300 ms after the last change before asking", async () => {
    const { clock, fetchPreview, refresher } = setup(OK);
    refresher.setRequest(REQUEST);
    clock.advance(200);
    refresher.setRequest({ ...REQUEST, leverage: 3 });
    clock.advance(200);
    expect(fetchPreview).not.toHaveBeenCalled();
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    expect(fetchPreview.mock.calls[0]?.[0].leverage).toBe(3);
    expect(refresher.getSnapshot().status).toBe("ready");
  });

  it("refreshes 15 s after each quote and places the expiry on the browser clock", async () => {
    const { clock, fetchPreview, refresher } = setup(OK);
    refresher.setRequest(REQUEST);
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    const current = refresher.getSnapshot().current;
    expect(current).not.toBeNull();
    // The preview's quote lives 20 s (expiresAt - servedAt), counted from arrival here.
    expect(current === null ? null : current.expiresAtMonotonic - current.receivedAtMonotonic).toBe(
      20_000,
    );
    clock.advance(QUOTE_TIMING.refreshMilliseconds);
    await settlePromises();
    expect(fetchPreview).toHaveBeenCalledTimes(2);
  });

  it("keeps the current quote on screen while its refresh loads", async () => {
    let resolveSecond: ((value: ChopApiResult<TradePreview>) => void) | null = null;
    let callCount = 0;
    const { clock, refresher } = setup(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({ ok: true, data: buildPreviewBody() });
      }
      return new Promise((resolve) => {
        resolveSecond = resolve;
      });
    });
    refresher.setRequest(REQUEST);
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    clock.advance(QUOTE_TIMING.refreshMilliseconds);
    expect(refresher.getSnapshot().status).toBe("loading");
    expect(refresher.getSnapshot().current).not.toBeNull();
    expect(resolveSecond).not.toBeNull();
  });

  it("sends nothing while hidden and refreshes at once on return when due", async () => {
    const { clock, fetchPreview, refresher } = setup(OK);
    refresher.setRequest(REQUEST);
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    refresher.setVisible(false);
    clock.advance(60_000);
    await settlePromises();
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    refresher.setVisible(true);
    clock.advance(0);
    await settlePromises();
    expect(fetchPreview).toHaveBeenCalledTimes(2);
  });

  it("waits for Retry-After on a 429", async () => {
    let callCount = 0;
    const { clock, fetchPreview, refresher } = setup(() => {
      callCount += 1;
      return Promise.resolve(
        callCount === 1
          ? {
              ok: false,
              failure: {
                kind: "http",
                status: 429,
                code: "RATE_LIMITED",
                message: "slow",
                retryAfterSeconds: 7,
              },
            }
          : { ok: true, data: buildPreviewBody() },
      );
    });
    refresher.setRequest(REQUEST);
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    expect(refresher.getSnapshot().status).toBe("rate_limited");
    clock.advance(6_999);
    await settlePromises();
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await settlePromises();
    expect(fetchPreview).toHaveBeenCalledTimes(2);
    expect(refresher.getSnapshot().status).toBe("ready");
  });

  it("does not repeat a refused quote on its own, but retries transient failures", async () => {
    const refused = setup(() =>
      Promise.resolve({
        ok: false,
        failure: {
          kind: "http",
          status: 422,
          code: "QUOTE_REFUSED",
          message: "Size too small",
          retryAfterSeconds: null,
        },
      }),
    );
    refused.refresher.setRequest(REQUEST);
    refused.clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    refused.clock.advance(60_000);
    await settlePromises();
    expect(refused.fetchPreview).toHaveBeenCalledTimes(1);
    expect(refused.refresher.getSnapshot()).toMatchObject({ status: "failed", current: null });

    const transient = setup(() =>
      Promise.resolve({
        ok: false,
        failure: {
          kind: "network",
          status: null,
          code: "NETWORK_ERROR",
          message: "down",
          retryAfterSeconds: null,
        },
      }),
    );
    transient.refresher.setRequest(REQUEST);
    transient.clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    transient.clock.advance(QUOTE_TIMING.transientRetryMilliseconds);
    await settlePromises();
    expect(transient.fetchPreview).toHaveBeenCalledTimes(2);
  });

  it("reports signed out when there is no session, and restarts for a new one", async () => {
    let signedIn = false;
    const { clock, fetchPreview, refresher } = setup(() =>
      Promise.resolve(signedIn ? { ok: true, data: buildPreviewBody() } : null),
    );
    refresher.setRequest(REQUEST);
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    expect(refresher.getSnapshot().status).toBe("signed_out");
    signedIn = true;
    refresher.restart();
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    expect(fetchPreview).toHaveBeenCalledTimes(2);
    expect(refresher.getSnapshot().status).toBe("ready");
  });

  it("drops the old quote when the inputs change, and ignores the old answer", async () => {
    let resolveFirst: ((value: ChopApiResult<TradePreview>) => void) | null = null;
    let callCount = 0;
    const { clock, refresher } = setup(() => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve({ ok: true, data: buildPreviewBody({ leverage: 3 }) });
    });
    refresher.setRequest(REQUEST);
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    refresher.setRequest({ ...REQUEST, leverage: 3 });
    expect(refresher.getSnapshot().current).toBeNull();
    const settleFirst = resolveFirst as ((value: ChopApiResult<TradePreview>) => void) | null;
    settleFirst?.({ ok: true, data: buildPreviewBody({ leverage: 2 }) });
    await settlePromises();
    expect(refresher.getSnapshot().current).toBeNull();
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    expect(refresher.getSnapshot().current?.preview.leverage).toBe(3);
  });

  it("shares one request between overlapping refreshNow calls", async () => {
    const { clock, fetchPreview, refresher } = setup(OK);
    refresher.setRequest(REQUEST);
    clock.advance(QUOTE_TIMING.debounceMilliseconds);
    await settlePromises();
    const first = refresher.refreshNow();
    const second = refresher.refreshNow();
    expect(first).toBe(second);
    const snapshot = await first;
    expect(snapshot.status).toBe("ready");
    expect(fetchPreview).toHaveBeenCalledTimes(2);
  });
});
