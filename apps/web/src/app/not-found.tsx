// File: apps/web/src/app/not-found.tsx
// Purpose: 404 page inside the app shell, used for unknown paths and for /trade/[symbol] segments that cannot
// be a market symbol. Shows Snibbu and offers one way back to the Board.

import type { Metadata } from "next";
import Link from "next/link";
import { SnibbuArtFigure } from "@/components/art/snibbu-art";
import { getButtonClassNames } from "@/components/ui/button";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";

export const metadata: Metadata = { title: PLACEHOLDER_COPY.notFoundTitle };

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-4 px-4 py-16 text-center lg:px-6 lg:py-24">
      <SnibbuArtFigure art="meditating" sizes="192px" className="w-48" />
      <div className="flex flex-col gap-2">
        <h1 className="text-title">{PLACEHOLDER_COPY.notFoundTitle}</h1>
        <p className="max-w-sm text-body text-ink-muted">{PLACEHOLDER_COPY.notFoundDescription}</p>
      </div>
      <Link href="/" className={getButtonClassNames("secondary")}>
        {PLACEHOLDER_COPY.backToBoard}
      </Link>
    </div>
  );
}
