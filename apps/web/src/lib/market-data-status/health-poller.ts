// File: apps/web/src/lib/market-data-status/health-poller.ts
// Purpose: framework-free poller for chop-api's GET /health that feeds the DataChip. It keeps the last
// valid response (so the chip can show last-known freshness with an "as of" time instead of blanking),
// backs off on failures, honours chop-api's own 429 Retry-After, pauses while the tab is hidden, and
// exposes subscribe/getSnapshot so React reads it through useSyncExternalStore. Clock, timers and fetch are
// injected so the behaviour is unit-tested without a browser.

import { parseHealthResponse, type HealthResponse } from "@/lib/chop-api/health-response";

/**
 * What the poller knows right now.
 * - checking: no answer yet (first load, or resumed after the tab was hidden with no prior answer).
 * - not_configured: the deployment has no chop-api address, so nothing is fetched.
 * - answered: the latest request returned a valid health body.
 * - unreachable: the latest request failed (network, timeout, non-2xx other than 429, or invalid body).
 * - throttled: chop-api's per-visitor limit answered 429; the poller waits for Retry-After.
 */
export type HealthPollPhase =
  "checking" | "not_configured" | "answered" | "unreachable" | "throttled";

export interface HealthPollSnapshot {
  readonly phase: HealthPollPhase;
  /** Last valid response, kept through later failures so last-known values can be shown. */
  readonly lastHealth: HealthResponse | null;
  /** Monotonic time (performance.now) when lastHealth arrived; used to age it without trusting wall clocks. */
  readonly lastHealthReceivedAtMonotonic: number | null;
  /** Wall-clock time (epoch ms) when lastHealth arrived, for "as of" labels. */
  readonly lastHealthReceivedAtEpoch: number | null;
  /** Monotonic time of the next scheduled request, or null when none is scheduled. */
  readonly nextAttemptAtMonotonic: number | null;
  /** Failed or throttled requests in a row; resets on a valid answer. */
  readonly consecutiveFailureCount: number;
}

export interface HealthPollerTimers {
  readonly setTimeout: (callback: () => void, delayMilliseconds: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

export interface HealthPollerDependencies {
  /** chop-api origin, or null when not configured. */
  readonly baseUrl: string | null;
  readonly fetchImplementation: typeof fetch;
  readonly timers: HealthPollerTimers;
  /** Monotonic milliseconds, normally performance.now(). */
  readonly monotonicNow: () => number;
  /** Wall-clock epoch milliseconds, normally Date.now(). */
  readonly epochNow: () => number;
}

/**
 * Poll cadence. chop-api's /health never calls Imperial and its state changes on a seconds scale (the live
 * threshold is 10 s), so every 5 s keeps the chip honest at about 12 requests a minute per tab, well inside
 * chop-api's default 300 per minute per visitor.
 */
export const HEALTH_POLL_TIMING = {
  intervalMilliseconds: 5_000,
  requestTimeoutMilliseconds: 4_000,
  /** Failure backoff doubles from the interval up to this cap. */
  maximumBackoffMilliseconds: 30_000,
  /** Bounds applied to chop-api's Retry-After so a bad header cannot stop or flood polling. */
  minimumRetryAfterMilliseconds: 5_000,
  maximumRetryAfterMilliseconds: 60_000,
} as const;

const INITIAL_SNAPSHOT: HealthPollSnapshot = {
  phase: "checking",
  lastHealth: null,
  lastHealthReceivedAtMonotonic: null,
  lastHealthReceivedAtEpoch: null,
  nextAttemptAtMonotonic: null,
  consecutiveFailureCount: 0,
};

/** Snapshot used for server rendering and the first client render, before any request can run. */
export const SERVER_HEALTH_POLL_SNAPSHOT: HealthPollSnapshot = INITIAL_SNAPSHOT;

/** Delay before the next attempt after `consecutiveFailureCount` failures in a row (1 = first failure). */
export function computeFailureBackoffMilliseconds(consecutiveFailureCount: number): number {
  const exponent = Math.max(0, consecutiveFailureCount - 1);
  return Math.min(
    HEALTH_POLL_TIMING.intervalMilliseconds * 2 ** exponent,
    HEALTH_POLL_TIMING.maximumBackoffMilliseconds,
  );
}

/**
 * Reads a Retry-After header (delta seconds or an HTTP date) and clamps it to the allowed range. Missing
 * or unreadable values fall back to the minimum.
 */
export function parseRetryAfterMilliseconds(
  retryAfterHeader: string | null,
  epochNow: number,
): number {
  const { minimumRetryAfterMilliseconds, maximumRetryAfterMilliseconds } = HEALTH_POLL_TIMING;
  const clamp = (milliseconds: number): number =>
    Math.min(Math.max(milliseconds, minimumRetryAfterMilliseconds), maximumRetryAfterMilliseconds);
  if (retryAfterHeader === null || retryAfterHeader.trim() === "") {
    return minimumRetryAfterMilliseconds;
  }
  const trimmedHeader = retryAfterHeader.trim();
  if (/^\d+$/.test(trimmedHeader)) {
    return clamp(Number(trimmedHeader) * 1000);
  }
  const retryAtEpoch = Date.parse(trimmedHeader);
  if (Number.isNaN(retryAtEpoch)) {
    return minimumRetryAfterMilliseconds;
  }
  return clamp(retryAtEpoch - epochNow);
}

export interface HealthPoller {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => HealthPollSnapshot;
  /** Starts polling immediately. Calling start while running does nothing. */
  readonly start: () => void;
  /** Stops polling and aborts any request in flight. Keeps the last snapshot. */
  readonly stop: () => void;
  /** Pauses while the tab is hidden and polls at once when it becomes visible again. */
  readonly setDocumentVisible: (isVisible: boolean) => void;
}

/** Outcome of one request, before it is folded into the snapshot. */
type HealthRequestOutcome =
  | { readonly kind: "answered"; readonly health: HealthResponse }
  | { readonly kind: "throttled"; readonly retryAfterMilliseconds: number }
  | { readonly kind: "unreachable" };

export function createHealthPoller(dependencies: HealthPollerDependencies): HealthPoller {
  const { baseUrl, fetchImplementation, timers, monotonicNow, epochNow } = dependencies;
  const listeners = new Set<() => void>();
  let snapshot: HealthPollSnapshot =
    baseUrl === null ? { ...INITIAL_SNAPSHOT, phase: "not_configured" } : INITIAL_SNAPSHOT;
  let isRunning = false;
  let isDocumentVisible = true;
  let scheduledTimerHandle: unknown = null;
  let inFlightAbortController: AbortController | null = null;
  // Each request gets a generation number so a late answer from a stopped or superseded request is ignored.
  let requestGeneration = 0;

  function publish(nextSnapshot: HealthPollSnapshot): void {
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

  async function requestHealth(
    healthUrl: string,
    abortController: AbortController,
  ): Promise<HealthRequestOutcome> {
    const timeoutHandle = timers.setTimeout(() => {
      abortController.abort();
    }, HEALTH_POLL_TIMING.requestTimeoutMilliseconds);
    try {
      const response = await fetchImplementation(healthUrl, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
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
        return { kind: "unreachable" };
      }
      const health = parseHealthResponse(await response.json());
      return health === null ? { kind: "unreachable" } : { kind: "answered", health };
    } catch {
      // Network errors, CORS refusals, timeouts and invalid JSON all mean the chip cannot trust the service.
      // An abort caused by stop() or a hidden tab also lands here; runAttempt discards it by generation.
      return { kind: "unreachable" };
    } finally {
      timers.clearTimeout(timeoutHandle);
    }
  }

  async function runAttempt(): Promise<void> {
    if (baseUrl === null || !isRunning || !isDocumentVisible) {
      return;
    }
    abortInFlightRequest();
    const attemptGeneration = requestGeneration;
    const abortController = new AbortController();
    inFlightAbortController = abortController;

    const outcome = await requestHealth(`${baseUrl}/health`, abortController);
    if (attemptGeneration !== requestGeneration) {
      // Superseded by a newer attempt, or cancelled by stop() or a hidden tab.
      return;
    }
    inFlightAbortController = null;

    switch (outcome.kind) {
      case "answered": {
        publish({
          phase: "answered",
          lastHealth: outcome.health,
          lastHealthReceivedAtMonotonic: monotonicNow(),
          lastHealthReceivedAtEpoch: epochNow(),
          nextAttemptAtMonotonic: monotonicNow() + HEALTH_POLL_TIMING.intervalMilliseconds,
          consecutiveFailureCount: 0,
        });
        scheduleAttempt(HEALTH_POLL_TIMING.intervalMilliseconds);
        return;
      }
      case "throttled": {
        publish({
          ...snapshot,
          phase: "throttled",
          nextAttemptAtMonotonic: monotonicNow() + outcome.retryAfterMilliseconds,
          consecutiveFailureCount: snapshot.consecutiveFailureCount + 1,
        });
        scheduleAttempt(outcome.retryAfterMilliseconds);
        return;
      }
      case "unreachable": {
        const consecutiveFailureCount = snapshot.consecutiveFailureCount + 1;
        const backoffMilliseconds = computeFailureBackoffMilliseconds(consecutiveFailureCount);
        publish({
          ...snapshot,
          phase: "unreachable",
          nextAttemptAtMonotonic: monotonicNow() + backoffMilliseconds,
          consecutiveFailureCount,
        });
        scheduleAttempt(backoffMilliseconds);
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
        // Coming back to the tab: the last answer may be minutes old, so ask straight away, unless chop-api
        // asked us to wait (429 Retry-After) and that wait has not run out.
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
  };
}
