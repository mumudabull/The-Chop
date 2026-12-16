// File: apps/web/src/app/layout.tsx
// Purpose: root App Router layout: global styles, self-hosted Inter and Nunito fonts (Nunito is the gold
// phone shell's face below 1024px), page metadata, the AuthProvider that
// owns wallet sign-in for every page, the FundsProvider that owns deposit and withdraw (T5: header balance,
// DepositWithdrawDialog and the transfer runner), and the AppShell (top bar, footer, phone tab bar and the DataChip's
// health poller) around every route.

import "@fontsource-variable/inter";
import "@fontsource-variable/nunito";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth/auth-provider";
import { FundsProvider } from "@/components/funds/funds-provider";
import { AppShell } from "@/components/shell/app-shell";

export const metadata: Metadata = {
  title: {
    default: "The Chop",
    template: "%s · The Chop",
  },
  description:
    "A Snibbu trading screen that shows each market's CHOP regime: how sideways it has been over the last 14 days.",
};

export const viewport: Viewport = {
  // Phone browsers tint their toolbar with this; it matches the gold phone top bar. Desktop browsers mostly
  // ignore it, and the desktop layout keeps its light bar.
  themeColor: "#F7C316",
  // Lets the phone tab bar extend under the home indicator; it pads itself by env(safe-area-inset-bottom).
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <FundsProvider>
            <AppShell>{children}</AppShell>
          </FundsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
