"use client";

// File: apps/web/src/components/shell/market-data-status-provider.tsx
// Purpose: owns the one chop-api /health poller for the whole page (the top-bar DataChip, the footer line
// and the Transparency page all read it, so a tab sends one request every 5 s, not one per chip), pauses
// it while the tab is hidden, and exposes useDataChipView(), which re-describes the snapshot once a second
// so ages count up between polls. Also renders a polite live region that announces state changes only.

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { getChopApiBaseUrl } from "@/lib/chop-api/chop-api-config";
import { DATA_CHIP_COPY } from "@/lib/interface-copy";
import { describeDataChip, type DataChipView } from "@/lib/market-data-status/data-chip-view";
import {
  createHealthPoller,
  SERVER_HEALTH_POLL_SNAPSHOT,
  type HealthPoller,
} from "@/lib/market-data-status/health-poller";

const HealthPollerContext = createContext<HealthPoller | null>(null);

/** How often displayed ages refresh. Ages are shown in whole seconds. */
const DISPLAY_CLOCK_INTERVAL_MILLISECONDS = 1000;

/**
 * Shared once-a-second clock. useSyncExternalStore needs a snapshot that only changes when subscribers are
 * notified, so the current time is stored and advanced by one interval that runs only while something
 * subscribes.
 */
const displayClock = (() => {
  const clockListeners = new Set<() => void>();
  let currentMonotonicMilliseconds = 0;
  let intervalHandle: ReturnType<typeof setInterval> | null = null;

  function tick(): void {
    currentMonotonicMilliseconds = performance.now();
    for (const listener of clockListeners) {
      listener();
    }
  }

  return {
    subscribe: (listener: () => void): (() => void) => {
      clockListeners.add(listener);
      if (intervalHandle === null) {
        currentMonotonicMilliseconds = performance.now();
        intervalHandle = setInterval(tick, DISPLAY_CLOCK_INTERVAL_MILLISECONDS);
      }
      return () => {
        clockListeners.delete(listener);
        if (clockListeners.size === 0 && intervalHandle !== null) {
          clearInterval(intervalHandle);
          intervalHandle = null;
        }
      };
    },
    getSnapshot: (): number => currentMonotonicMilliseconds,
    getServerSnapshot: (): number => 0,
  };
})();

function createBrowserHealthPoller(): HealthPoller {
  return createHealthPoller({
    baseUrl: getChopApiBaseUrl(),
    // Wrapped so the global is looked up at call time and keeps its `this` binding.
    fetchImplementation: (input, init) => fetch(input, init),
    timers: {
      setTimeout: (callback, delayMilliseconds) => setTimeout(callback, delayMilliseconds),
      clearTimeout: (handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    },
    monotonicNow: () => performance.now(),
    epochNow: () => Date.now(),
  });
}

export interface MarketDataStatusProviderProps {
  readonly children: ReactNode;
}

export function MarketDataStatusProvider({ children }: MarketDataStatusProviderProps) {
  // Created once per mounted shell. Nothing runs until the effect below starts it in the browser.
  const [healthPoller] = useState(createBrowserHealthPoller);

  useEffect(() => {
    function handleVisibilityChange(): void {
      healthPoller.setDocumentVisible(document.visibilityState === "visible");
    }
    healthPoller.setDocumentVisible(document.visibilityState === "visible");
    healthPoller.start();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      healthPoller.stop();
    };
  }, [healthPoller]);

  return (
    <HealthPollerContext.Provider value={healthPoller}>
      {children}
      <DataStateAnnouncer />
    </HealthPollerContext.Provider>
  );
}

function useHealthPoller(): HealthPoller {
  const healthPoller = useContext(HealthPollerContext);
  if (healthPoller === null) {
    throw new Error("useDataChipView must be used inside MarketDataStatusProvider");
  }
  return healthPoller;
}

/**
 * The shared once-a-second monotonic clock (performance.now), for countdowns and ages elsewhere on the page, such as
 * the market list's "retrying in Ns". Returns 0 during server rendering.
 */
export function useMonotonicDisplayClock(): number {
  return useSyncExternalStore(
    displayClock.subscribe,
    displayClock.getSnapshot,
    displayClock.getServerSnapshot,
  );
}

/** The current DataChip view, refreshed on every poll and once a second for ages and countdowns. */
export function useDataChipView(): DataChipView {
  const healthPoller = useHealthPoller();
  const snapshot = useSyncExternalStore(
    healthPoller.subscribe,
    healthPoller.getSnapshot,
    () => SERVER_HEALTH_POLL_SNAPSHOT,
  );
  const monotonicNow = useSyncExternalStore(
    displayClock.subscribe,
    displayClock.getSnapshot,
    displayClock.getServerSnapshot,
  );
  return describeDataChip(snapshot, monotonicNow);
}

/**
 * Announces "Market data: Delayed" and similar when the state changes. The text holds only the state
 * label, never the ticking age, so screen readers hear changes, not a countdown.
 */
function DataStateAnnouncer() {
  const dataChipView = useDataChipView();
  return (
    <p role="status" className="sr-only">
      {DATA_CHIP_COPY.stateAnnouncement(dataChipView.label)}
    </p>
  );
}
