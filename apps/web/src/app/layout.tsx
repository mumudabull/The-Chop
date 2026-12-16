// File: apps/web/src/app/layout.tsx
// Purpose: root App Router layout: global styles, the self-hosted snibbu.fun faces (Bricolage Grotesque for
// display type, Geist and Geist Mono for the interface and numbers), page metadata, the AuthProvider that
// owns wallet sign-in for every page, and the AppShell (top bar, footer, phone tab bar and the DataChip's
// health poller) around every route.

import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth/auth-provider";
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
  // Phone browsers tint their toolbar with this; it matches the dark glass top bar and the page canvas.
  themeColor: "#0A0907",
  // Lets the phone tab bar extend under the home indicator; it pads itself by env(safe-area-inset-bottom).
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
