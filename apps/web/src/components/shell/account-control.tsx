// File: apps/web/src/components/shell/account-control.tsx
// Purpose: the reserved place for the wallet and account control in the app shell. Wallet sign-in (T4) owns
// ConnectModal, SignInStep, AccountMenu, SessionExpiredSheet and the memory-only session store, and fills
// this slot: "Connect wallet" when signed out, the account menu when signed in, and later the profile
// switcher (T7, profiles 0 to 5, only when connected). Until then the slot renders an empty, measurable
// container so tests can find the slot. Callers set its display (for example "hidden lg:flex").

import { joinClassNames } from "@/lib/class-names";

/** Where the slot is rendered: the right end of the desktop top bar, or the phone menu sheet. */
export type AccountControlPlacement = "top-bar" | "phone-menu";

export interface AccountControlProps {
  readonly placement: AccountControlPlacement;
  readonly className?: string;
}

export function AccountControl({ placement, className }: AccountControlProps) {
  return (
    <div
      data-account-slot={placement}
      className={joinClassNames("items-center gap-2", className)}
    />
  );
}
