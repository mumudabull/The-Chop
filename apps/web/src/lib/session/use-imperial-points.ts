"use client";

// File: apps/web/src/lib/session/use-imperial-points.ts
// Purpose: reads the signed-in wallet's Imperial Points for the active season from chop-api once per sign-in (and
// again whenever `refreshNumber` changes), cancelling a read that is no longer wanted. No polling: Imperial credits
// points in weekly batches, so a figure read on page load stays current until the next Sunday close. A
// session-ending 401 is handled by readImperialPoints, which marks the session rejected and opens the re-sign sheet.

import { useEffect, useState } from "react";
import type { ChopApiFailure } from "../chop-api/chop-api-request";
import { readImperialPoints, type ImperialPoints } from "./session-api";

export type ImperialPointsState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly points: ImperialPoints }
  | { readonly status: "failed"; readonly failure: ChopApiFailure };

interface SettledRead {
  readonly requestKey: string;
  readonly state: ImperialPointsState;
}

const IDLE: ImperialPointsState = { status: "idle" };
const LOADING: ImperialPointsState = { status: "loading" };

/**
 * @param wallet the signed-in wallet, or null when signed out (nothing is read).
 * @param refreshNumber bump it to read again, for example from a Retry button.
 */
export function useImperialPoints(wallet: string | null, refreshNumber = 0): ImperialPointsState {
  const [settled, setSettled] = useState<SettledRead | null>(null);
  const requestKey = wallet === null ? null : `${wallet}#${String(refreshNumber)}`;

  useEffect(() => {
    if (requestKey === null) {
      return;
    }
    const controller = new AbortController();
    void readImperialPoints(controller.signal).then((result) => {
      if (controller.signal.aborted) {
        return;
      }
      setSettled({
        requestKey,
        state:
          result === null
            ? IDLE
            : result.ok
              ? { status: "loaded", points: result.data }
              : { status: "failed", failure: result.failure },
      });
    });
    return () => {
      controller.abort();
    };
  }, [requestKey]);

  if (requestKey === null) {
    return IDLE;
  }
  // Until this request's answer arrives, the read is in flight.
  return settled?.requestKey === requestKey ? settled.state : LOADING;
}
