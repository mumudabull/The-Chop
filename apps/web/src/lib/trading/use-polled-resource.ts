"use client";

// File: apps/web/src/lib/trading/use-polled-resource.ts
// Purpose: one React hook for the trade screen's read-only chop-api reads (market, halt status, ticket config, the
// profile's positions, idle USDC). It reads once per key and refresh token, optionally polls on an interval while the
// tab is visible, pauses while hidden, keeps the last good answer through later failures (passdown 2.6: show last
// known values with an as-of time rather than blanking), and cancels reads that are no longer wanted. Only GET reads
// use this hook; orders never do.

import { useEffect, useEffectEvent, useState } from "react";
import type { ChopApiFailure, ChopApiResult } from "../chop-api/chop-api-request";

export interface PolledResource<Data> {
  /** `signed_out`: the read needs a session and there is none. */
  readonly status: "idle" | "loading" | "loaded" | "failed" | "signed_out";
  /** The newest good answer for this key, kept through later failures. */
  readonly data: Data | null;
  /** The latest failure; cleared by the next good answer. */
  readonly failure: ChopApiFailure | null;
  /** Epoch milliseconds when `data` arrived. */
  readonly receivedAtEpoch: number | null;
}

interface KeyedResource<Data> {
  readonly key: string;
  readonly resource: PolledResource<Data>;
}

const IDLE: PolledResource<never> = Object.freeze({
  status: "idle",
  data: null,
  failure: null,
  receivedAtEpoch: null,
});

const LOADING: PolledResource<never> = Object.freeze({
  status: "loading",
  data: null,
  failure: null,
  receivedAtEpoch: null,
});

export interface PolledResourceOptions<Data> {
  /** Identity of the read (symbol, wallet). null pauses the hook and returns idle. */
  readonly key: string | null;
  /** Null when the read needs a session and there is none. */
  readonly read: (signal: AbortSignal) => Promise<ChopApiResult<Data> | null>;
  /** Poll interval while visible, or null to read once per key and refresh token. */
  readonly intervalMilliseconds: number | null;
  /** Bump to read again now (after an order, or a Retry press). */
  readonly refreshToken?: number;
}

export function usePolledResource<Data>({
  key,
  read,
  intervalMilliseconds,
  refreshToken = 0,
}: PolledResourceOptions<Data>): PolledResource<Data> {
  const [keyed, setKeyed] = useState<KeyedResource<Data> | null>(null);
  const runRead = useEffectEvent(read);

  useEffect(() => {
    if (key === null) {
      return;
    }
    let controller: AbortController | null = null;
    let timerHandle: ReturnType<typeof setTimeout> | null = null;
    let isActive = true;

    function scheduleNext(): void {
      if (intervalMilliseconds === null || !isActive || document.visibilityState !== "visible") {
        return;
      }
      timerHandle = setTimeout(() => {
        timerHandle = null;
        void readNow();
      }, intervalMilliseconds);
    }

    async function readNow(): Promise<void> {
      controller?.abort();
      const currentController = new AbortController();
      controller = currentController;
      const result = await runRead(currentController.signal);
      if (!isActive || currentController.signal.aborted || key === null) {
        return;
      }
      const settledKey = key;
      if (result === null) {
        setKeyed({
          key: settledKey,
          resource: { status: "signed_out", data: null, failure: null, receivedAtEpoch: null },
        });
      } else if (result.ok) {
        setKeyed({
          key: settledKey,
          resource: {
            status: "loaded",
            data: result.data,
            failure: null,
            receivedAtEpoch: Date.now(),
          },
        });
      } else if (result.failure.kind !== "aborted") {
        const { failure } = result;
        setKeyed((previous) => ({
          key: settledKey,
          resource: {
            status: "failed",
            data: previous?.key === settledKey ? previous.resource.data : null,
            failure,
            receivedAtEpoch:
              previous?.key === settledKey ? previous.resource.receivedAtEpoch : null,
          },
        }));
      }
      scheduleNext();
    }

    function handleVisibilityChange(): void {
      if (document.visibilityState === "visible") {
        if (timerHandle === null && intervalMilliseconds !== null) {
          void readNow();
        }
      } else if (timerHandle !== null) {
        clearTimeout(timerHandle);
        timerHandle = null;
      }
    }

    void readNow();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      isActive = false;
      controller?.abort();
      if (timerHandle !== null) {
        clearTimeout(timerHandle);
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [key, intervalMilliseconds, refreshToken]);

  if (key === null) {
    return IDLE;
  }
  if (keyed?.key !== key) {
    return LOADING;
  }
  return keyed.resource;
}
