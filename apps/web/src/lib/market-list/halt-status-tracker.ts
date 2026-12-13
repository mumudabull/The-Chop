// File: apps/web/src/lib/market-list/halt-status-tracker.ts
// Purpose: checks Imperial halt status, through chop-api's GET /v1/markets/:symbol/halt, only for the markets a
// visitor can currently see. Imperial has no bulk halt endpoint, and chop-api caps its halt calls to Imperial at a
// per-minute budget (T3, apps/chop-api/src/market-data/halt-cache.ts), so asking for all 342 markets at once would
// spend that budget for every visitor and still leave most rows unanswered. This tracker instead:
// - checks only symbols the UI reports as visible, at most two requests at a time and two a second,
// - re-checks a visible market once its answer is a minute old, and never re-checks hidden ones,
// - pauses every check when chop-api says its halt budget or our visitor limit is spent (503 UPSTREAM_RATE_LIMITED
//   or 429), for the Retry-After it sends, and keeps the last answers meanwhile,
// - pauses while the tab is hidden.
// Snapshot entries keep their identity until they change, so each table row re-renders only for its own market.

import { parseRetryAfterMilliseconds } from "@/lib/market-data-status/health-poller";
import {
  chopApiErrorBodySchema,
  haltResponseSchema,
  type HaltStatus,
} from "./market-list-response";

/**
 * - checking: a request for this market is in flight and nothing is known yet.
 * - known: chop-api answered with Imperial's flags (possibly stale, see halt.stale).
 * - unavailable: the last check failed and nothing earlier is known.
 * - not_listed: chop-api says Imperial does not list the market (delisted since the list loaded).
 * Markets never checked have no entry at all.
 */
export type HaltCheckState = "checking" | "known" | "unavailable" | "not_listed";

export interface HaltCheckEntry {
  readonly state: HaltCheckState;
  /** Newest answer, kept through later failures. */
  readonly halt: HaltStatus | null;
}

export interface HaltTrackerSnapshot {
  readonly entries: ReadonlyMap<string, HaltCheckEntry>;
  /** Monotonic time until which checks are paused at chop-api's request, or null. */
  readonly pausedUntilMonotonic: number | null;
}

export interface HaltTrackerTimers {
  readonly setTimeout: (callback: () => void, delayMilliseconds: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

export interface HaltTrackerDependencies {
  readonly baseUrl: string | null;
  readonly fetchImplementation: typeof fetch;
  readonly timers: HaltTrackerTimers;
  readonly monotonicNow: () => number;
  readonly epochNow: () => number;
}

export const HALT_CHECK_TIMING = {
  /** A visible market's answer is re-checked once it is this old. */
  refreshAfterMilliseconds: 60_000,
  /** A failed check is retried after this long, if the market is still visible. */
  retryAfterFailureMilliseconds: 30_000,
  /** Requests at once. */
  maximumConcurrentRequests: 2,
  /**
   * Spacing between request starts. A screenful (about 15 rows) is checked in under 8 s; after that a tab sends one
   * request per visible market per minute, plus bursts only while scrolling to unchecked rows.
   */
  minimumRequestSpacingMilliseconds: 500,
  requestTimeoutMilliseconds: 5_000,
  /** How often expired answers for visible markets are looked for. */
  sweepIntervalMilliseconds: 5_000,
} as const;

const EMPTY_SNAPSHOT: HaltTrackerSnapshot = { entries: new Map(), pausedUntilMonotonic: null };

export const SERVER_HALT_TRACKER_SNAPSHOT: HaltTrackerSnapshot = EMPTY_SNAPSHOT;

export interface HaltStatusTracker {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => HaltTrackerSnapshot;
  /**
   * Replaces the set of markets on screen. Several UI surfaces can report at once (the table and the market picker),
   * so each reports under its own key and the tracker checks the union.
   */
  readonly setVisibleSymbols: (reporterKey: string, symbols: readonly string[]) => void;
  readonly start: () => void;
  readonly stop: () => void;
  readonly setDocumentVisible: (isVisible: boolean) => void;
}

type HaltRequestOutcome =
  | { readonly kind: "answered"; readonly halt: HaltStatus }
  | { readonly kind: "not_listed" }
  | { readonly kind: "paused"; readonly retryAfterMilliseconds: number }
  | { readonly kind: "failed" };

export function createHaltStatusTracker(dependencies: HaltTrackerDependencies): HaltStatusTracker {
  const { baseUrl, fetchImplementation, timers, monotonicNow, epochNow } = dependencies;
  const listeners = new Set<() => void>();
  let snapshot: HaltTrackerSnapshot = EMPTY_SNAPSHOT;
  let isRunning = false;
  let isDocumentVisible = true;
  const visibleSymbolsByReporter = new Map<string, readonly string[]>();
  /** Monotonic time each market was last answered or failed, to decide when it is due again. */
  const lastAttemptOutcomeAt = new Map<string, { at: number; succeeded: boolean }>();
  const inFlight = new Map<string, AbortController>();
  let lastRequestStartedAt: number | null = null;
  let pumpTimerHandle: unknown = null;
  let sweepTimerHandle: unknown = null;

  function publish(nextSnapshot: HaltTrackerSnapshot): void {
    snapshot = nextSnapshot;
    for (const listener of listeners) {
      listener();
    }
  }

  function setEntry(symbol: string, entry: HaltCheckEntry): void {
    const entries = new Map(snapshot.entries);
    entries.set(symbol, entry);
    publish({ ...snapshot, entries });
  }

  /** Visible symbols across reporters, in the order reported (table rows top to bottom first). */
  function visibleSymbols(): string[] {
    const ordered = new Set<string>();
    for (const symbols of visibleSymbolsByReporter.values()) {
      for (const symbol of symbols) {
        ordered.add(symbol);
      }
    }
    return [...ordered];
  }

  function isDue(symbol: string, now: number): boolean {
    if (inFlight.has(symbol)) {
      return false;
    }
    const entry = snapshot.entries.get(symbol);
    if (entry?.state === "not_listed") {
      return false;
    }
    const lastOutcome = lastAttemptOutcomeAt.get(symbol);
    if (lastOutcome === undefined) {
      return true;
    }
    const waitMilliseconds = lastOutcome.succeeded
      ? HALT_CHECK_TIMING.refreshAfterMilliseconds
      : HALT_CHECK_TIMING.retryAfterFailureMilliseconds;
    return now - lastOutcome.at >= waitMilliseconds;
  }

  function clearPumpTimer(): void {
    if (pumpTimerHandle !== null) {
      timers.clearTimeout(pumpTimerHandle);
      pumpTimerHandle = null;
    }
  }

  function schedulePump(delayMilliseconds: number): void {
    clearPumpTimer();
    pumpTimerHandle = timers.setTimeout(() => {
      pumpTimerHandle = null;
      pump();
    }, delayMilliseconds);
  }

  function scheduleSweep(): void {
    if (sweepTimerHandle !== null) {
      timers.clearTimeout(sweepTimerHandle);
    }
    sweepTimerHandle = timers.setTimeout(() => {
      sweepTimerHandle = null;
      pump();
      if (isRunning && isDocumentVisible) {
        scheduleSweep();
      }
    }, HALT_CHECK_TIMING.sweepIntervalMilliseconds);
  }

  /** Starts as many due checks as the concurrency, spacing and pause rules allow. */
  function pump(): void {
    if (baseUrl === null || !isRunning || !isDocumentVisible) {
      return;
    }
    const now = monotonicNow();
    if (snapshot.pausedUntilMonotonic !== null) {
      if (snapshot.pausedUntilMonotonic > now) {
        schedulePump(snapshot.pausedUntilMonotonic - now);
        return;
      }
      publish({ ...snapshot, pausedUntilMonotonic: null });
    }
    if (inFlight.size >= HALT_CHECK_TIMING.maximumConcurrentRequests) {
      return;
    }
    const nextSymbol = visibleSymbols().find((symbol) => isDue(symbol, now));
    if (nextSymbol === undefined) {
      return;
    }
    if (lastRequestStartedAt !== null) {
      const sinceLastStart = now - lastRequestStartedAt;
      if (sinceLastStart < HALT_CHECK_TIMING.minimumRequestSpacingMilliseconds) {
        schedulePump(HALT_CHECK_TIMING.minimumRequestSpacingMilliseconds - sinceLastStart);
        return;
      }
    }
    lastRequestStartedAt = now;
    void checkSymbol(nextSymbol);
    // Try to start the next one after the spacing interval.
    schedulePump(HALT_CHECK_TIMING.minimumRequestSpacingMilliseconds);
  }

  async function requestHalt(
    symbol: string,
    abortController: AbortController,
  ): Promise<HaltRequestOutcome> {
    const timeoutHandle = timers.setTimeout(() => {
      abortController.abort();
    }, HALT_CHECK_TIMING.requestTimeoutMilliseconds);
    try {
      const response = await fetchImplementation(
        `${String(baseUrl)}/v1/markets/${encodeURIComponent(symbol)}/halt`,
        {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          headers: { accept: "application/json" },
          signal: abortController.signal,
        },
      );
      if (response.status === 404) {
        return { kind: "not_listed" };
      }
      const retryAfterMilliseconds = parseRetryAfterMilliseconds(
        response.headers.get("retry-after"),
        epochNow(),
      );
      if (response.status === 429) {
        return { kind: "paused", retryAfterMilliseconds };
      }
      if (response.status === 503) {
        const errorBody = chopApiErrorBodySchema.safeParse(await response.json());
        // chop-api's halt budget (or Imperial's limit) is spent: every market would get the same answer.
        if (errorBody.success && errorBody.data.error.code === "UPSTREAM_RATE_LIMITED") {
          return { kind: "paused", retryAfterMilliseconds };
        }
        return { kind: "failed" };
      }
      if (!response.ok) {
        return { kind: "failed" };
      }
      const parsed = haltResponseSchema.safeParse(await response.json());
      return parsed.success ? { kind: "answered", halt: parsed.data.halt } : { kind: "failed" };
    } catch {
      return { kind: "failed" };
    } finally {
      timers.clearTimeout(timeoutHandle);
    }
  }

  /**
   * The entry after a refresh that failed or was throttled: the earlier answer is kept but marked stale, so the
   * list shows it as an earlier answer instead of a current "No halt". A null answer means nothing is known yet.
   */
  function retainEarlierAnswer(knownHalt: HaltStatus | null): HaltCheckEntry {
    if (knownHalt === null) {
      return { state: "unavailable", halt: null };
    }
    return { state: "known", halt: knownHalt.stale ? knownHalt : { ...knownHalt, stale: true } };
  }

  async function checkSymbol(symbol: string): Promise<void> {
    const abortController = new AbortController();
    inFlight.set(symbol, abortController);
    const previous = snapshot.entries.get(symbol);
    if (previous === undefined) {
      setEntry(symbol, { state: "checking", halt: null });
    }
    const outcome = await requestHalt(symbol, abortController);
    // stop() or a hidden tab aborted this request; leave the entry as it was so it is checked again later.
    if (inFlight.get(symbol) !== abortController) {
      return;
    }
    inFlight.delete(symbol);
    const now = monotonicNow();
    const knownHalt = snapshot.entries.get(symbol)?.halt ?? null;
    switch (outcome.kind) {
      case "answered":
        lastAttemptOutcomeAt.set(symbol, { at: now, succeeded: true });
        setEntry(symbol, { state: "known", halt: outcome.halt });
        break;
      case "not_listed":
        lastAttemptOutcomeAt.set(symbol, { at: now, succeeded: true });
        setEntry(symbol, { state: "not_listed", halt: null });
        break;
      case "paused": {
        // Not this market's fault: check it again as soon as the pause ends.
        lastAttemptOutcomeAt.delete(symbol);
        const entries = new Map(snapshot.entries);
        entries.set(symbol, retainEarlierAnswer(knownHalt));
        publish({ entries, pausedUntilMonotonic: now + outcome.retryAfterMilliseconds });
        break;
      }
      case "failed":
        lastAttemptOutcomeAt.set(symbol, { at: now, succeeded: false });
        setEntry(symbol, retainEarlierAnswer(knownHalt));
        break;
    }
    pump();
  }

  function abortAll(): void {
    for (const [symbol, abortController] of inFlight) {
      abortController.abort();
      // A check that was cut off has no answer; drop a "checking" placeholder so it reads as not checked.
      if (snapshot.entries.get(symbol)?.state === "checking") {
        const entries = new Map(snapshot.entries);
        entries.delete(symbol);
        snapshot = { ...snapshot, entries };
      }
    }
    inFlight.clear();
    for (const listener of listeners) {
      listener();
    }
  }

  function clearTimers(): void {
    clearPumpTimer();
    if (sweepTimerHandle !== null) {
      timers.clearTimeout(sweepTimerHandle);
      sweepTimerHandle = null;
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
    setVisibleSymbols(reporterKey, symbols) {
      if (symbols.length === 0) {
        visibleSymbolsByReporter.delete(reporterKey);
      } else {
        visibleSymbolsByReporter.set(reporterKey, symbols);
      }
      pump();
    },
    start() {
      if (isRunning || baseUrl === null) {
        return;
      }
      isRunning = true;
      pump();
      scheduleSweep();
    },
    stop() {
      isRunning = false;
      clearTimers();
      abortAll();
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
        pump();
        scheduleSweep();
      } else {
        clearTimers();
        abortAll();
      }
    },
  };
}
