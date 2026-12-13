"use client";

// File: apps/web/src/lib/funds/use-funds-overview.ts
// Purpose: reads the deposit and withdraw overview (T5) for one profile while the dialog is open: once when it opens,
// again whenever the profile or `refreshNumber` changes, cancelling a read that is no longer wanted. A different
// profile never shows the previous profile's numbers: until its own answer arrives the state is "loading" (UX/UI
// spec, T7 and T5 checklist: "no mixed data on switch").

import { useEffect, useState } from "react";
import type { ChopApiFailure } from "../chop-api/chop-api-request";
import { readFundsOverview, type FundsOverview } from "./funds-api";

export type FundsOverviewState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly overview: FundsOverview }
  | { readonly status: "failed"; readonly failure: ChopApiFailure };

interface SettledRead {
  readonly requestKey: string;
  readonly state: FundsOverviewState;
}

const IDLE: FundsOverviewState = { status: "idle" };
const LOADING: FundsOverviewState = { status: "loading" };

/**
 * @param wallet the signed-in wallet, or null when signed out (nothing is read).
 * @param isActive false while the dialog is closed (nothing is read).
 */
export function useFundsOverview(
  wallet: string | null,
  profileIndex: number,
  isActive: boolean,
  refreshNumber: number,
): FundsOverviewState {
  const [settled, setSettled] = useState<SettledRead | null>(null);
  const requestKey =
    wallet === null || !isActive
      ? null
      : `${wallet}#${String(profileIndex)}#${String(refreshNumber)}`;

  useEffect(() => {
    if (requestKey === null) {
      return;
    }
    const controller = new AbortController();
    void readFundsOverview(profileIndex, controller.signal).then((result) => {
      if (controller.signal.aborted) {
        return;
      }
      setSettled({
        requestKey,
        state: result.ok
          ? { status: "loaded", overview: result.data }
          : { status: "failed", failure: result.failure },
      });
    });
    return () => {
      controller.abort();
    };
  }, [requestKey, profileIndex]);

  if (requestKey === null) {
    return IDLE;
  }
  return settled?.requestKey === requestKey ? settled.state : LOADING;
}
