"use client";

// File: apps/web/src/lib/trading/use-quote-refresher.ts
// Purpose: React binding for QuoteRefresher (quote-refresher.ts). One refresher per mounted ticket: it follows the
// draft's preview request, pauses while the tab is hidden, starts over when the session changes (a quote priced for
// one authorization is not reused for another), and exposes refreshNow for the check at Confirm. Also provides a
// once-a-second monotonic clock for the quote countdown.

import { useEffect, useState, useSyncExternalStore } from "react";
import { QuoteRefresher, type QuoteSnapshot } from "./quote-refresher";
import { fetchTradePreview, type TradePreviewRequest } from "./trading-api";

function createBrowserQuoteRefresher(): QuoteRefresher {
  return new QuoteRefresher({
    fetchPreview: (request, signal) => fetchTradePreview(request, signal),
    timers: {
      setTimeout: (callback, delayMilliseconds) => setTimeout(callback, delayMilliseconds),
      clearTimeout: (handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    },
    monotonicNow: () => performance.now(),
  });
}

const SERVER_SNAPSHOT: QuoteSnapshot = {
  status: "idle",
  requestKey: null,
  current: null,
  failure: null,
  retryAtMonotonic: null,
};

export interface QuoteRefresherBinding {
  readonly snapshot: QuoteSnapshot;
  readonly refreshNow: () => Promise<QuoteSnapshot>;
}

/**
 * @param request the draft to price, or null when it is incomplete or not an open order.
 * @param sessionIdentity changes whenever the session does (for example `signed_in:<wallet>`), so quotes restart.
 */
export function useQuoteRefresher(
  request: TradePreviewRequest | null,
  sessionIdentity: string,
): QuoteRefresherBinding {
  const [refresher] = useState(createBrowserQuoteRefresher);
  const snapshot = useSyncExternalStore(
    refresher.subscribe,
    refresher.getSnapshot,
    () => SERVER_SNAPSHOT,
  );

  useEffect(() => {
    refresher.setRequest(request);
    // The request object is rebuilt on each render; the refresher compares by key, so this is cheap.
  }, [refresher, request]);

  useEffect(() => {
    refresher.restart();
  }, [refresher, sessionIdentity]);

  useEffect(() => {
    function handleVisibilityChange(): void {
      refresher.setVisible(document.visibilityState === "visible");
    }
    handleVisibilityChange();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [refresher]);

  useEffect(
    () => () => {
      refresher.stop();
    },
    [refresher],
  );

  return { snapshot, refreshNow: () => refresher.refreshNow() };
}

/** performance.now(), updated once a second while mounted, for countdowns. */
export function useMonotonicClock(): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const update = (): void => {
      setNow(performance.now());
    };
    const startHandle = setTimeout(update, 0);
    const intervalHandle = setInterval(update, 1000);
    return () => {
      clearTimeout(startHandle);
      clearInterval(intervalHandle);
    };
  }, []);
  return now;
}
