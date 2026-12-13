"use client";

// File: apps/web/src/lib/session/use-account-balances.ts
// Purpose: reads the signed-in wallet's idle USDC from chop-api once per `requestNumber` (the account menu bumps
// it each time it opens), cancelling a read that is no longer wanted. No polling: balances in the header arrive
// with T5. A session-ending 401 is handled by readAccountBalances, which marks the session rejected and opens the
// re-sign sheet.

import { useEffect, useState } from "react";
import type { ChopApiFailure } from "../chop-api/chop-api-request";
import { readAccountBalances, type AccountBalances } from "./session-api";

export type AccountBalancesState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly balances: AccountBalances }
  | { readonly status: "failed"; readonly failure: ChopApiFailure };

interface SettledRead {
  readonly requestKey: string;
  readonly state: AccountBalancesState;
}

const IDLE: AccountBalancesState = { status: "idle" };
const LOADING: AccountBalancesState = { status: "loading" };

/**
 * @param requestNumber null while nothing should be read; each new number triggers one read.
 * @param wallet the signed-in wallet, or null when signed out.
 */
export function useAccountBalances(
  requestNumber: number | null,
  wallet: string | null,
): AccountBalancesState {
  const [settled, setSettled] = useState<SettledRead | null>(null);
  const requestKey =
    requestNumber === null || wallet === null ? null : `${wallet}#${String(requestNumber)}`;

  useEffect(() => {
    if (requestKey === null) {
      return;
    }
    const controller = new AbortController();
    void readAccountBalances(controller.signal).then((result) => {
      if (controller.signal.aborted) {
        return;
      }
      setSettled({
        requestKey,
        state:
          result === null
            ? IDLE
            : result.ok
              ? { status: "loaded", balances: result.data }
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
