// File: apps/web/src/app/dev/ui/page.dev.tsx
// Purpose: DEVELOPMENT ONLY route for the /dev/ui component gallery (passdown 2.2 and 2.9 U0). The ".dev.tsx"
// extension is registered as a page extension only for the `next dev` server (see next.config.ts), so in
// production builds this file is not a route and neither it nor the fixtures it imports are compiled.
// The notFound() guard is a second line of defence if the extension rule is ever changed.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GalleryPage } from "@/dev/gallery/gallery-page";

export const metadata: Metadata = {
  title: "Component gallery",
  robots: { index: false, follow: false },
};

export default function DevelopmentGalleryRoute() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  return <GalleryPage />;
}
