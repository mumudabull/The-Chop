"use client";

// File: apps/web/src/components/markets/market-data-hooks.ts
// Purpose: React access to the market list poller and the halt tracker. Each is one module-level instance per
// browser tab, shared by every surface that shows markets (the All markets list on the Board, the MarketChip strip
// and market picker on Trade), and runs only while at least one of them is mounted: the first mount starts it, the
// last unmount stops it and keeps its data, so moving from Board to Trade shows the list at once. Both pause while
// the tab is hidden. Components read them through useSyncExternalStore, so a halt answer for one market re-renders
// only the row that shows that market.

import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { getChopApiBaseUrl } from "@/lib/chop-api/chop-api-config";
import {
  createHaltStatusTracker,
  SERVER_HALT_TRACKER_SNAPSHOT,
  type HaltCheckEntry,
  type HaltStatusTracker,
} from "@/lib/market-list/halt-status-tracker";
import {
  createMarketListPoller,
  SERVER_MARKET_LIST_SNAPSHOT,
  type MarketListPoller,
  type MarketListSnapshot,
} from "@/lib/market-list/market-list-poller";

interface SharedTimers {
  readonly setTimeout: (callback: () => void, delayMilliseconds: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

const browserTimers: SharedTimers = {
  setTimeout: (callback, delayMilliseconds) => setTimeout(callback, delayMilliseconds),
  clearTimeout: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

/** Wrapped so the global fetch is looked up at call time and keeps its `this` binding. */
function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, init);
}

interface Startable {
  readonly start: () => void;
  readonly stop: () => void;
  readonly setDocumentVisible: (isVisible: boolean) => void;
}

/**
 * Starts a shared poller on the first acquire and stops it on the last release, following the tab's visibility
 * while running. Instances are created lazily so nothing runs during server rendering.
 */
function createSharedLifecycle<Instance extends Startable>(createInstance: () => Instance) {
  let instance: Instance | null = null;
  let holderCount = 0;

  function handleVisibilityChange(): void {
    instance?.setDocumentVisible(document.visibilityState === "visible");
  }

  function get(): Instance {
    instance ??= createInstance();
    return instance;
  }

  return {
    get,
    acquire(): () => void {
      const sharedInstance = get();
      holderCount += 1;
      if (holderCount === 1) {
        sharedInstance.setDocumentVisible(document.visibilityState === "visible");
        sharedInstance.start();
        document.addEventListener("visibilitychange", handleVisibilityChange);
      }
      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        holderCount -= 1;
        if (holderCount === 0) {
          document.removeEventListener("visibilitychange", handleVisibilityChange);
          sharedInstance.stop();
        }
      };
    },
  };
}

const sharedMarketListPoller = createSharedLifecycle<MarketListPoller>(() =>
  createMarketListPoller({
    baseUrl: getChopApiBaseUrl(),
    fetchImplementation: browserFetch,
    timers: browserTimers,
    monotonicNow: () => performance.now(),
    epochNow: () => Date.now(),
  }),
);

const sharedHaltTracker = createSharedLifecycle<HaltStatusTracker>(() =>
  createHaltStatusTracker({
    baseUrl: getChopApiBaseUrl(),
    fetchImplementation: browserFetch,
    timers: browserTimers,
    monotonicNow: () => performance.now(),
    epochNow: () => Date.now(),
  }),
);

// Stable subscribe and snapshot functions, so useSyncExternalStore never resubscribes on re-render.
function subscribeToMarketList(listener: () => void): () => void {
  return sharedMarketListPoller.get().subscribe(listener);
}

function readMarketListSnapshot(): MarketListSnapshot {
  return sharedMarketListPoller.get().getSnapshot();
}

function readServerMarketListSnapshot(): MarketListSnapshot {
  return SERVER_MARKET_LIST_SNAPSHOT;
}

function subscribeToHaltTracker(listener: () => void): () => void {
  return sharedHaltTracker.get().subscribe(listener);
}

function readHaltPause(): number | null {
  return sharedHaltTracker.get().getSnapshot().pausedUntilMonotonic;
}

function readServerHaltPause(): number | null {
  return SERVER_HALT_TRACKER_SNAPSHOT.pausedUntilMonotonic;
}

function readNoHaltEntry(): HaltCheckEntry | undefined {
  return undefined;
}

export interface MarketListState {
  readonly snapshot: MarketListSnapshot;
  /** Asks chop-api again now (Retry buttons). */
  readonly retry: () => void;
}

/** The shared market list, kept polling while the calling component is mounted. */
export function useMarketList(): MarketListState {
  useEffect(() => sharedMarketListPoller.acquire(), []);
  const snapshot = useSyncExternalStore(
    subscribeToMarketList,
    readMarketListSnapshot,
    readServerMarketListSnapshot,
  );
  const retry = useCallback(() => {
    sharedMarketListPoller.get().retryNow();
  }, []);
  return { snapshot, retry };
}

/** Keeps the halt tracker running while the calling component is mounted; returns its pause deadline. */
export function useHaltTracking(): number | null {
  useEffect(() => sharedHaltTracker.acquire(), []);
  return useSyncExternalStore(subscribeToHaltTracker, readHaltPause, readServerHaltPause);
}

/** The halt check for one market. Re-renders only when that market's entry changes. */
export function useHaltEntry(symbol: string): HaltCheckEntry | undefined {
  const readEntry = useCallback(
    () => sharedHaltTracker.get().getSnapshot().entries.get(symbol),
    [symbol],
  );
  return useSyncExternalStore(subscribeToHaltTracker, readEntry, readNoHaltEntry);
}

/** How long a row must stay on screen before its halt status is asked for, so fast scrolling sends nothing. */
const VISIBILITY_SETTLE_MILLISECONDS = 300;

/**
 * Watches the elements carrying `data-market-symbol` inside `containerRef` and reports which are on screen to the
 * halt tracker under `reporterKey`, in on-screen order, once scrolling settles. `rowsSignature` must change whenever
 * the rendered rows change so the observer re-attaches. `scrollRootRef` is the scrolling ancestor when it is not
 * the page (the market picker's list).
 */
export function useVisibleMarketReporter(
  reporterKey: string,
  containerRef: RefObject<HTMLElement | null>,
  rowsSignature: string,
  scrollRootRef?: RefObject<HTMLElement | null>,
): void {
  const visibleSymbolsRef = useRef(new Set<string>());

  useEffect(() => {
    const container = containerRef.current;
    if (container === null || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const tracker = sharedHaltTracker.get();
    const visibleSymbols = visibleSymbolsRef.current;
    visibleSymbols.clear();
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    function reportSoon(): void {
      if (settleTimer !== null) {
        clearTimeout(settleTimer);
      }
      settleTimer = setTimeout(() => {
        settleTimer = null;
        if (container === null) {
          return;
        }
        // Report in DOM order so the rows nearest the top are checked first.
        const ordered = Array.from(
          container.querySelectorAll<HTMLElement>("[data-market-symbol]"),
          (element) => element.dataset["marketSymbol"] ?? "",
        ).filter((symbol) => visibleSymbols.has(symbol));
        tracker.setVisibleSymbols(reporterKey, ordered);
      }, VISIBILITY_SETTLE_MILLISECONDS);
    }

    const observer = new IntersectionObserver(
      (observedEntries) => {
        for (const observedEntry of observedEntries) {
          const symbol = (observedEntry.target as HTMLElement).dataset["marketSymbol"];
          if (symbol === undefined) {
            continue;
          }
          if (observedEntry.isIntersecting) {
            visibleSymbols.add(symbol);
          } else {
            visibleSymbols.delete(symbol);
          }
        }
        reportSoon();
      },
      { root: scrollRootRef?.current ?? null },
    );
    for (const rowElement of container.querySelectorAll<HTMLElement>("[data-market-symbol]")) {
      observer.observe(rowElement);
    }
    return () => {
      observer.disconnect();
      if (settleTimer !== null) {
        clearTimeout(settleTimer);
      }
      tracker.setVisibleSymbols(reporterKey, []);
    };
  }, [reporterKey, containerRef, rowsSignature, scrollRootRef]);
}
