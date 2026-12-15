"use client";

// File: apps/web/src/components/phone/session-switch.tsx
// Purpose: SessionSwitch renders one of two server-rendered pieces of the phone Board depending on the
// wallet session: the signed-in piece while a session is live, the signed-out piece otherwise (signed out
// or expired). The session lives in browser memory only, so the server and the first client render are
// always signed out and nothing flashes on load.

import type { ReactNode } from "react";
import { useSessionSnapshot } from "@/components/auth/auth-provider";

export interface SessionSwitchProps {
  readonly signedIn: ReactNode;
  readonly signedOut: ReactNode;
}

export function SessionSwitch({ signedIn, signedOut }: SessionSwitchProps) {
  const session = useSessionSnapshot();
  return session.status === "signed_in" ? signedIn : signedOut;
}
