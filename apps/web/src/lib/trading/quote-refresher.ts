// File: apps/web/src/lib/trading/quote-refresher.ts
// Purpose: keeps the order ticket's preview (Imperial quote, both fees, liquidation projection) fresh without wasting
// Imperial's rate budget (spec v1 3.2, quote freshness): a new request is sent 300 ms after the inputs stop changing,
// the quote is refreshed every 15 s while the tab is visible (Imperial's quoteId lives 20 s), nothing is fetched
// while the tab is hidden, a 429 waits for Retry-After, and transport failures retry on a short timer while refusals
// (Imperial said no to these inputs) wait for the trader. These are read-only GET requests; orders are never sent
// from here. Plain TypeScript with injected timers and clock so the schedule is unit tested; the React hook lives in
// use-quote-refresher.ts.

import type { ChopApiFailure, ChopApiResult } from "../chop-api/chop-api-request";
import { tradePreviewRequestKey, type TradePreview, type TradePreviewRequest } from "./trading-api";

export const QUOTE_TIMING = {
  /** Wait after the last input change before asking for a quote. */
  debounceMilliseconds: 300,
  /** Refresh a quote this long after it arrived (it expires 20 s after Imperial served it). */
  refreshMilliseconds: 15_000,
  /** Retry after a network or server failure. */
  transientRetryMilliseconds: 5_000,
  /** Wait after a 429 that carried no Retry-After header. */
  defaultRateLimitMilliseconds: 10_000,
} as const;

/** A preview as received, with its expiry moved onto this browser's monotonic clock. */
export interface ReceivedPreview {
  readonly preview: TradePreview;
  readonly receivedAtMonotonic: number;
  /**
   * When the quoteId expires, on this browser's clock: arrival time plus the quote's lifetime (expiresAt minus
   * servedAt, both Imperial's clock), so a skewed wall clock cannot shorten or stretch the countdown.
   */
  readonly expiresAtMonotonic: number;
}

export type QuoteStatus =
  /** No complete draft to price. */
  | "idle"
  /** No session: chop-api prices drafts only for a signed-in wallet. */
  | "signed_out"
  | "loading"
  | "ready"
  | "failed"
  | "rate_limited";

export interface QuoteSnapshot {
  readonly status: QuoteStatus;
  readonly requestKey: string | null;
  /** The newest preview for the current inputs; null when there is none (inputs changed, or the last read failed). */
  readonly current: ReceivedPreview | null;
  readonly failure: ChopApiFailure | null;
  /** Monotonic time when a rate-limited quote may be asked for again. */
  readonly retryAtMonotonic: number | null;
}

export interface QuoteRefresherTimers {
  readonly setTimeout: (callback: () => void, delayMilliseconds: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

export interface QuoteRefresherDependencies {
  readonly fetchPreview: (
    request: TradePreviewRequest,
    signal: AbortSignal,
  ) => Promise<ChopApiResult<TradePreview> | null>;
  readonly timers: QuoteRefresherTimers;
  /** Monotonic milliseconds (performance.now in the browser). */
  readonly monotonicNow: () => number;
}

const IDLE_SNAPSHOT: QuoteSnapshot = Object.freeze({
  status: "idle",
  requestKey: null,
  current: null,
  failure: null,
  retryAtMonotonic: null,
});

/** Failures that will not change if the same inputs are sent again: Imperial or chop-api refused the values. */
function isRefusal(failure: ChopApiFailure): boolean {
  return (
    failure.kind === "http" &&
    failure.status !== null &&
    failure.status >= 400 &&
    failure.status < 500 &&
    failure.status !== 408 &&
    failure.status !== 429
  );
}

export class QuoteRefresher {
  readonly #dependencies: QuoteRefresherDependencies;
  readonly #listeners = new Set<() => void>();
  #snapshot: QuoteSnapshot = IDLE_SNAPSHOT;
  #request: TradePreviewRequest | null = null;
  #isVisible = true;
  #timerHandle: unknown = null;
  #inFlight: AbortController | null = null;
  #pendingRefresh: Promise<QuoteSnapshot> | null = null;

  constructor(dependencies: QuoteRefresherDependencies) {
    this.#dependencies = dependencies;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): QuoteSnapshot => this.#snapshot;

  /** Sets the draft to price, or null when the draft is incomplete. Unchanged inputs keep the current quote. */
  setRequest(request: TradePreviewRequest | null): void {
    const requestKey = request === null ? null : tradePreviewRequestKey(request);
    if (requestKey === this.#snapshot.requestKey) {
      return;
    }
    this.#request = request;
    this.#cancelPending();
    if (request === null) {
      this.#publish(IDLE_SNAPSHOT);
      return;
    }
    this.#publish({
      status: "loading",
      requestKey,
      current: null,
      failure: null,
      retryAtMonotonic: null,
    });
    this.#schedule(QUOTE_TIMING.debounceMilliseconds);
  }

  /** Pauses all requests while the tab is hidden; on return, refreshes at once if the quote is due. */
  setVisible(isVisible: boolean): void {
    if (isVisible === this.#isVisible) {
      return;
    }
    this.#isVisible = isVisible;
    if (!isVisible) {
      this.#cancelPending();
      return;
    }
    if (this.#request === null || this.#snapshot.status === "signed_out") {
      return;
    }
    this.#schedule(this.#delayUntilDue());
  }

  /**
   * Fetches a new quote now and resolves with the resulting snapshot. Used at Confirm when the quote is older than
   * 18 s, and by the Retry action. Concurrent calls share one request.
   */
  refreshNow(): Promise<QuoteSnapshot> {
    if (this.#request === null) {
      return Promise.resolve(this.#snapshot);
    }
    if (this.#pendingRefresh !== null) {
      return this.#pendingRefresh;
    }
    this.#cancelPending();
    return this.#fetch();
  }

  /**
   * Drops the current quote and prices the same inputs again, for a new session (signed in, signed again, another
   * wallet): the previous answer belonged to a different authorization.
   */
  restart(): void {
    const request = this.#request;
    this.#request = null;
    this.#cancelPending();
    this.#publish(IDLE_SNAPSHOT);
    this.setRequest(request);
  }

  /** Cancels any timer and request in flight. The next restart() or setRequest() starts again. */
  stop(): void {
    this.#cancelPending();
  }

  #delayUntilDue(): number {
    const { current, status, retryAtMonotonic } = this.#snapshot;
    const now = this.#dependencies.monotonicNow();
    if (status === "rate_limited" && retryAtMonotonic !== null) {
      return Math.max(0, retryAtMonotonic - now);
    }
    if (current === null) {
      return 0;
    }
    return Math.max(0, current.receivedAtMonotonic + QUOTE_TIMING.refreshMilliseconds - now);
  }

  #schedule(delayMilliseconds: number): void {
    this.#clearTimer();
    if (!this.#isVisible) {
      return;
    }
    this.#timerHandle = this.#dependencies.timers.setTimeout(() => {
      this.#timerHandle = null;
      void this.#fetch();
    }, delayMilliseconds);
  }

  #clearTimer(): void {
    if (this.#timerHandle !== null) {
      this.#dependencies.timers.clearTimeout(this.#timerHandle);
      this.#timerHandle = null;
    }
  }

  #cancelPending(): void {
    this.#clearTimer();
    this.#inFlight?.abort();
    this.#inFlight = null;
    this.#pendingRefresh = null;
  }

  #fetch(): Promise<QuoteSnapshot> {
    const request = this.#request;
    if (request === null) {
      return Promise.resolve(this.#snapshot);
    }
    this.#clearTimer();
    this.#inFlight?.abort();
    const controller = new AbortController();
    this.#inFlight = controller;
    const requestKey = tradePreviewRequestKey(request);
    if (this.#snapshot.status !== "loading") {
      // Keep showing the current quote while its replacement loads; the timer shows it is refreshing.
      this.#publish({ ...this.#snapshot, status: "loading", requestKey, failure: null });
    }
    const pending = this.#dependencies
      .fetchPreview(request, controller.signal)
      .then((result) => this.#settle(controller, requestKey, result));
    this.#pendingRefresh = pending;
    return pending;
  }

  #settle(
    controller: AbortController,
    requestKey: string,
    result: ChopApiResult<TradePreview> | null,
  ): QuoteSnapshot {
    if (controller.signal.aborted || this.#inFlight !== controller) {
      return this.#snapshot;
    }
    this.#inFlight = null;
    this.#pendingRefresh = null;
    const now = this.#dependencies.monotonicNow();

    if (result === null) {
      this.#publish({
        status: "signed_out",
        requestKey,
        current: null,
        failure: null,
        retryAtMonotonic: null,
      });
      return this.#snapshot;
    }

    if (result.ok) {
      const lifetime = Math.max(0, result.data.quote.expiresAt - result.data.quote.servedAt);
      this.#publish({
        status: "ready",
        requestKey,
        current: {
          preview: result.data,
          receivedAtMonotonic: now,
          expiresAtMonotonic: now + lifetime,
        },
        failure: null,
        retryAtMonotonic: null,
      });
      this.#schedule(QUOTE_TIMING.refreshMilliseconds);
      return this.#snapshot;
    }

    const { failure } = result;
    if (failure.kind === "aborted") {
      return this.#snapshot;
    }
    if (failure.status === 429) {
      const waitMilliseconds =
        failure.retryAfterSeconds === null
          ? QUOTE_TIMING.defaultRateLimitMilliseconds
          : failure.retryAfterSeconds * 1000;
      this.#publish({
        status: "rate_limited",
        requestKey,
        current: null,
        failure,
        retryAtMonotonic: now + waitMilliseconds,
      });
      this.#schedule(waitMilliseconds);
      return this.#snapshot;
    }
    this.#publish({ status: "failed", requestKey, current: null, failure, retryAtMonotonic: null });
    if (!isRefusal(failure)) {
      this.#schedule(QUOTE_TIMING.transientRetryMilliseconds);
    }
    return this.#snapshot;
  }

  #publish(snapshot: QuoteSnapshot): void {
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
