// File: apps/web/src/app/layout.tsx
// Purpose: root App Router layout: global styles, self-hosted Inter font, page metadata, the shared
// header/footer frame, and the AuthProvider that owns wallet sign-in for every page.

import "@fontsource-variable/inter";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth/auth-provider";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: {
    default: "The Chop",
    template: "%s · The Chop",
  },
  description:
    "A Snibbu trading screen that shows each market's CHOP regime: how sideways it has been over the last 14 days.",
};

export const viewport: Viewport = {
  themeColor: "#FAFAF9",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <AuthProvider>
          <SiteHeader />
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </AuthProvider>
      </body>
    </html>
  );
}
