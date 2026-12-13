// File: apps/web/src/lib/market-list/market-list-poller.ts
// Purpose: framework-free poller behind the All markets list and the MarketChip strip. It loads chop-api's full
// market list (GET /v1/markets) once, then polls the compact price list (GET /v1/prices) every 2 s and merges it
// in, refreshing the full list every 60 s or as soon as the price list names a market the list does not have (a
// new listing) or leaves one out (a delisting). It keeps the last good data through failures so the UI can show it
// dimmed with an "as of" time, backs off on errors, honours chop-api's 429 Retry-After, pauses while the tab is
// hidden, and exposes subscribe/getSnapshot for useSyncExternalStore. Rows whose prices did not change keep their
// object identity, so memoized table rows skip re-rendering. Clock, timers and fetch are injected for unit tests.

import { parseRetryAfterMilliseconds } from "@/lib/market-data-status/health-poller";
import {
  marketListResponseSchema,
  priceListResponseSchema,
  type Market,
  type MarketDataStatusSummary,
  type MarketPrice,
} from "./market-list-response";

/**
 * - not_configured: the deployment has no chop-api address; nothing is fetched.
 * - loading: no market list yet (first load, or chop-api is still loading Imperial's list).
 * - ready: the latest request succeeded.
 * - unreachable: the latest request failed (network, timeout, 5xx, invalid body); last data is kept.
 * - throttled: chop-api's per-visitor limit answered 429; polling waits for Retry-After; last data is kept.
 */
export type MarketListPhase = "not_configured" | "loading" | "ready" | "unreachable" | "throttled";

export interface MarketListSnapshot {
  readonly phase: MarketListPhase;
  /** Every listed market in symbol order with its newest price, or null before the first list arrives. */
  readonly markets: readonly Market[] | null;
  /** chop-api's freshness summary from the newest answer. */
  readonly status: MarketDataStatusSummary | null;
  /** Wall-clock time (epoch ms) of the newest successful answer, for "as of" labels. */
  readonly lastSuccessAtEpoch: number | null;
  /** Monotonic time of the next scheduled request, for countdowns; null when none is scheduled. */
  readonly nextAttemptAtMonotonic: number | null;
  /** Failed or throttled requests in a row; resets on success. */
  readonly consecutiveFailureCount: number;
}

export interface MarketListPollerTimers {
  readonly setTimeout: (callback: () => void, delayMilliseconds: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

export interface MarketListPollerDependencies {
  /** chop-api origin, or null when not configured. */
  readonly baseUrl: string | null;
  readonly fetchImplementation: typeof fetch;
  readonly timers: MarketListPollerTimers;
  /** Monotonic milliseconds, normally performance.now(). */
  readonly monotonicNow: () => number;
  /** Wall-clock epoch milliseconds, normally Date.now(). */
  readonly epochNow: () => number;
}

/**
 * Poll cadence. 2 s matches chop-api's price cache design (T3: "/v1/prices for 2 s polling", shared body with an
 * ETag) and Imperial's ~1 s stream. The full list carries leverage, funding and listings, which change on a minutes
 * scale. One tab sends about 30 price requests and 1 list request a minute, inside chop-api's default 300 per
 * minute per visitor alongside /health and halt checks.
 */
export const MARKET_LIST_POLL_TIMING = {
  priceIntervalMilliseconds: 2_000,
  catalogRefreshMilliseconds: 60_000,
  /** While chop-api has not loaded Imperial's list yet, ask again this often. */
  catalogNotLoadedRetryMilliseconds: 2_000,
  priceRequestTimeoutMilliseconds: 5_000,
  catalogRequestTimeoutMilliseconds: 10_000,
  /** Failure backoff doubles from the price interval up to this cap. */
  maximumBackoffMilliseconds: 30_000,
  /** A list-and-prices mismatch triggers an early list refresh at most this often. */
  minimumEarlyCatalogRefreshMilliseconds: 10_000,
} as const;

const INITIAL_SNAPSHOT: MarketListSnapshot = {
  phase: "loading",
  markets: null,
  status: null,
  lastSuccessAtEpoch: null,
  nextAttemptAtMonotonic: null,
  consecutiveFailureCount: 0,
};

/** Snapshot for server rendering and the first client render, before any request can run. */
export const SERVER_MARKET_LIST_SNAPSHOT: MarketListSnapshot = INITIAL_SNAPSHOT;

/** Delay before the next attempt after `consecutiveFailureCount` failures in a row (1 = first failure). */
export function computeMarketListBackoffMilliseconds(consecutiveFailureCount: number): number {
  const exponent = Math.max(0, consecutiveFailureCount - 1);
  return Math.min(
    MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds * 2 ** exponent,
    MARKET_LIST_POLL_TIMING.maximumBackoffMilliseconds,
  );
}

/** Markets in symbol order, the default and only stable order the list opens in (spec v1 3.1 item 5). */
export function sortMarketsBySymbol(markets: readonly Market[]): Market[] {
  return [...markets].sort((first, second) =>
    first.symbol < second.symbol ? -1 : first.symbol > second.symbol ? 1 : 0,
  );
}

function priceFieldsEqual(market: Market, price: MarketPrice): boolean {
  return (
    market.markPrice === price.markPrice &&
    market.dailyPriceChangePercent === price.dailyPriceChangePercent &&
    market.bestBid === price.bestBid &&
    market.bestAsk === price.bestAsk &&
    market.priceSource === price.priceSource &&
    market.priceObservedAt === price.priceObservedAt
  );
}

export interface PriceMergeResult {
  readonly markets: readonly Market[];
  /** True when the price list names a market the list lacks, or omits one the list has. */
  readonly catalogMismatch: boolean;
  /** True when at least one row changed. */
  readonly changed: boolean;
}

/**
 * Overlays a price list onto the market list. Unchanged rows keep their object identity; if nothing changed, the
 * same array is returned so subscribers see no change.
 */
export function mergePrices(
  markets: readonly Market[],
  prices: readonly MarketPrice[],
): PriceMergeResult {
  const pricesBySymbol = new Map(prices.map((price) => [price.symbol, price]));
  const missingFromPrices = markets.some((market) => !pricesBySymbol.has(market.symbol));
  const catalogMismatch = missingFromPrices || pricesBySymbol.size !== markets.length;
  const mergedMarkets = markets.map((market) => {
    const price = pricesBySymbol.get(market.symbol);
    if (price === undefined || priceFieldsEqual(market, price)) {
      return market;
    }
    return {
      ...market,
      markPrice: price.markPrice,
      dailyPriceChangePercent: price.dailyPriceChangePercent,
      bestBid: price.bestBid,
      bestAsk: price.bestAsk,
      priceSource: price.priceSource,
      priceObservedAt: price.priceObservedAt,
    };
  });
  const changed = mergedMarkets.some((market, index) => market !== markets[index]);
  return { markets: changed ? mergedMarkets : markets, catalogMismatch, changed };
}

export interface MarketListPoller {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => MarketListSnapshot;
  /** Starts polling immediately. Calling start while running does nothing. */
  readonly start: () => void;
  /** Stops polling and aborts any request in flight. Keeps the last snapshot. */
  readonly stop: () => void;
  /** Pauses while the tab is hidden and asks at once when it becomes visible again. */
  readonly setDocumentVisible: (isVisible: boolean) => void;
  /** Asks again now, for a Retry button. Ignored while chop-api's Retry-After wait is running. */
  readonly retryNow: () => void;
}

type RequestOutcome<Body> =
  | { readonly kind: "answered"; readonly body: Body }
  | { readonly kind: "throttled"; readonly retryAfterMilliseconds: number }
  | { readonly kind: "failed" };

export function createMarketListPoller(
  dependencies: MarketListPollerDependencies,
): MarketListPoller {
  const { baseUrl, fetchImplementation, timers, monotonicNow, epochNow } = dependencies;
  const listeners = new Set<() => void>();
  let snapshot: MarketListSnapshot =
    baseUrl === null ? { ...INITIAL_SNAPSHOT, phase: "not_configured" } : INITIAL_SNAPSHOT;
  let isRunning = false;
  let isDocumentVisible = true;
  let scheduledTimerHandle: unknown = null;
  let inFlightAbortController: AbortController | null = null;
  // Each request gets a generation number so a late answer from a stopped or superseded request is ignored.
  let requestGeneration = 0;
  /** Monotonic time the full list was last loaded; null forces a list request next. */
  let catalogLoadedAtMonotonic: number | null = null;
  let lastEarlyCatalogRefreshAtMonotonic: number | null = null;
  let catalogRefreshRequested = false;

  function publish(nextSnapshot: MarketListSnapshot): void {
    snapshot = nextSnapshot;
    for (const listener of listeners) {
      listener();
    }
  }

  function clearScheduledAttempt(): void {
    if (scheduledTimerHandle !== null) {
      timers.clearTimeout(scheduledTimerHandle);
      scheduledTimerHandle = null;
    }
  }

  function abortInFlightRequest(): void {
    requestGeneration += 1;
    inFlightAbortController?.abort();
    inFlightAbortController = null;
  }

  function scheduleAttempt(delayMilliseconds: number): void {
    clearScheduledAttempt();
    scheduledTimerHandle = timers.setTimeout(() => {
      scheduledTimerHandle = null;
      void runAttempt();
    }, delayMilliseconds);
  }

  async function requestJson<Body>(
    path: string,
    parseBody: (body: unknown) => Body | null,
    timeoutMilliseconds: number,
    abortController: AbortController,
  ): Promise<RequestOutcome<Body>> {
    const timeoutHandle = timers.setTimeout(() => {
      abortController.abort();
    }, timeoutMilliseconds);
    try {
      const response = await fetchImplementation(`${String(baseUrl)}${path}`, {
        method: "GET",
        // Revalidate with chop-api's ETag every time: an unchanged list costs a bodiless 304, a changed one is new.
        cache: "no-cache",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { accept: "application/json" },
        signal: abortController.signal,
      });
      if (response.status === 429) {
        return {
          kind: "throttled",
          retryAfterMilliseconds: parseRetryAfterMilliseconds(
            response.headers.get("retry-after"),
            epochNow(),
          ),
        };
      }
      if (!response.ok) {
        return { kind: "failed" };
      }
      const body = parseBody(await response.json());
      return body === null ? { kind: "failed" } : { kind: "answered", body };
    } catch {
      // Network errors, CORS refusals, timeouts and invalid JSON. An abort from stop() or a hidden tab also lands
      // here; runAttempt discards it by generation.
      return { kind: "failed" };
    } finally {
      timers.clearTimeout(timeoutHandle);
    }
  }

  function isCatalogDue(): boolean {
    if (catalogLoadedAtMonotonic === null || snapshot.markets === null || catalogRefreshRequested) {
      return true;
    }
    return (
      monotonicNow() - catalogLoadedAtMonotonic >=
      MARKET_LIST_POLL_TIMING.catalogRefreshMilliseconds
    );
  }

  /** Requests an early list refresh after a list-and-prices mismatch, at most once per interval. */
  function requestEarlyCatalogRefresh(): void {
    const now = monotonicNow();
    if (
      lastEarlyCatalogRefreshAtMonotonic === null ||
      now - lastEarlyCatalogRefreshAtMonotonic >=
        MARKET_LIST_POLL_TIMING.minimumEarlyCatalogRefreshMilliseconds
    ) {
      lastEarlyCatalogRefreshAtMonotonic = now;
      catalogRefreshRequested = true;
    }
  }

  function handleFailure(): void {
    const consecutiveFailureCount = snapshot.consecutiveFailureCount + 1;
    const backoffMilliseconds = computeMarketListBackoffMilliseconds(consecutiveFailureCount);
    publish({
      ...snapshot,
      phase: "unreachable",
      nextAttemptAtMonotonic: monotonicNow() + backoffMilliseconds,
      consecutiveFailureCount,
    });
    scheduleAttempt(backoffMilliseconds);
  }

  function handleThrottled(retryAfterMilliseconds: number): void {
    publish({
      ...snapshot,
      phase: "throttled",
      nextAttemptAtMonotonic: monotonicNow() + retryAfterMilliseconds,
      consecutiveFailureCount: snapshot.consecutiveFailureCount + 1,
    });
    scheduleAttempt(retryAfterMilliseconds);
  }

  async function runAttempt(): Promise<void> {
    if (baseUrl === null || !isRunning || !isDocumentVisible) {
      return;
    }
    abortInFlightRequest();
    const attemptGeneration = requestGeneration;
    const abortController = new AbortController();
    inFlightAbortController = abortController;

    if (isCatalogDue()) {
      const outcome = await requestJson(
        "/v1/markets",
        (body) => {
          const parsed = marketListResponseSchema.safeParse(body);
          return parsed.success ? parsed.data : null;
        },
        MARKET_LIST_POLL_TIMING.catalogRequestTimeoutMilliseconds,
        abortController,
      );
      if (attemptGeneration !== requestGeneration) {
        return;
      }
      inFlightAbortController = null;
      switch (outcome.kind) {
        case "throttled":
          handleThrottled(outcome.retryAfterMilliseconds);
          return;
        case "failed":
          handleFailure();
          return;
        case "answered": {
          const listBody = outcome.body;
          // chop-api answers an empty list with no catalog time while it is still loading Imperial's list: keep
          // showing whatever was there (skeleton on first load) and ask again shortly.
          const catalogNotLoaded =
            listBody.markets.length === 0 && listBody.status.catalogUpdatedAt === null;
          if (catalogNotLoaded) {
            publish({
              ...snapshot,
              phase: snapshot.markets === null ? "loading" : "ready",
              status: listBody.status,
              nextAttemptAtMonotonic:
                monotonicNow() + MARKET_LIST_POLL_TIMING.catalogNotLoadedRetryMilliseconds,
              consecutiveFailureCount: 0,
            });
            scheduleAttempt(MARKET_LIST_POLL_TIMING.catalogNotLoadedRetryMilliseconds);
            return;
          }
          catalogLoadedAtMonotonic = monotonicNow();
          catalogRefreshRequested = false;
          publish({
            phase: "ready",
            markets: sortMarketsBySymbol(listBody.markets),
            status: listBody.status,
            lastSuccessAtEpoch: epochNow(),
            nextAttemptAtMonotonic:
              monotonicNow() + MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds,
            consecutiveFailureCount: 0,
          });
          scheduleAttempt(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
          return;
        }
      }
    }

    const outcome = await requestJson(
      "/v1/prices",
      (body) => {
        const parsed = priceListResponseSchema.safeParse(body);
        return parsed.success ? parsed.data : null;
      },
      MARKET_LIST_POLL_TIMING.priceRequestTimeoutMilliseconds,
      abortController,
    );
    if (attemptGeneration !== requestGeneration) {
      return;
    }
    inFlightAbortController = null;
    switch (outcome.kind) {
      case "throttled":
        handleThrottled(outcome.retryAfterMilliseconds);
        return;
      case "failed":
        handleFailure();
        return;
      case "answered": {
        const currentMarkets = snapshot.markets ?? [];
        const merge = mergePrices(currentMarkets, outcome.body.prices);
        if (merge.catalogMismatch) {
          requestEarlyCatalogRefresh();
        }
        publish({
          phase: "ready",
          markets: merge.markets,
          status: outcome.body.status,
          lastSuccessAtEpoch: epochNow(),
          nextAttemptAtMonotonic:
            monotonicNow() + MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds,
          consecutiveFailureCount: 0,
        });
        scheduleAttempt(MARKET_LIST_POLL_TIMING.priceIntervalMilliseconds);
        return;
      }
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return snapshot;
    },
    start() {
      if (isRunning || baseUrl === null) {
        return;
      }
      isRunning = true;
      void runAttempt();
    },
    stop() {
      isRunning = false;
      clearScheduledAttempt();
      abortInFlightRequest();
      if (snapshot.nextAttemptAtMonotonic !== null) {
        publish({ ...snapshot, nextAttemptAtMonotonic: null });
      }
    },
    setDocumentVisible(isVisible) {
      if (isVisible === isDocumentVisible) {
        return;
      }
      isDocumentVisible = isVisible;
      if (!isRunning) {
        return;
      }
      if (isVisible) {
        const remainingThrottleMilliseconds =
          snapshot.phase === "throttled" && snapshot.nextAttemptAtMonotonic !== null
            ? snapshot.nextAttemptAtMonotonic - monotonicNow()
            : 0;
        if (remainingThrottleMilliseconds > 0) {
          scheduleAttempt(remainingThrottleMilliseconds);
        } else {
          void runAttempt();
        }
      } else {
        clearScheduledAttempt();
        abortInFlightRequest();
      }
    },
    retryNow() {
      if (!isRunning || !isDocumentVisible) {
        return;
      }
      if (
        snapshot.phase === "throttled" &&
        snapshot.nextAttemptAtMonotonic !== null &&
        snapshot.nextAttemptAtMonotonic > monotonicNow()
      ) {
        return;
      }
      clearScheduledAttempt();
      void runAttempt();
    },
  };
}
