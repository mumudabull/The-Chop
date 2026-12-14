// File: apps/web/src/app/layout.tsx
// Purpose: root App Router layout: global styles, self-hosted Inter font, page metadata, the AuthProvider that
// owns wallet sign-in for every page, and the AppShell (top bar, footer, phone tab bar and the DataChip's
// health poller) around every route.

import "@fontsource-variable/inter";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth/auth-provider";
import { AppShell } from "@/components/shell/app-shell";

/**
 * Absolute origin for Open Graph images. Vercel sets VERCEL_URL per deployment (no scheme). Local
 * builds fall back to the public production host so shared cards do not point at localhost.
 */
function resolveMetadataBase(): URL {
  const vercelHost = process.env["VERCEL_URL"]?.trim();
  if (vercelHost !== undefined && vercelHost !== "") {
    return new URL(`https://${vercelHost}`);
  }
  return new URL("https://the-chop.vercel.app");
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "The Chop",
    template: "%s · The Chop",
  },
  description:
    "The CHOP Index grades how sideways a market has been. A Snibbu trading screen for perpetuals.",
};

export const viewport: Viewport = {
  themeColor: "#FAFAF9",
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
