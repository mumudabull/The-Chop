"use client";

// File: apps/web/src/components/shell/floating-mascot.tsx
// Purpose: FloatingMascot, Snibbu's 68px bubble that floats above the gold phone tab bar (design brief
// section 2) on the Board, Portfolio and Rewards, linking to the regime explainer on the Board. It is never
// shown on trade screens, where mascot art is not allowed beyond the small regime badge, nor from 1024px.
// It also renders an in-flow spacer below the footer so the bubble never covers the last line of a page.

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SNIBBU_ART } from "@/components/art/snibbu-art";
import { PHONE_SHELL_COPY } from "@/lib/interface-copy";
import { BOARD_REGIMES_ANCHOR } from "@/lib/navigation";

/** Routes that show the bubble (design brief: Board, Portfolio empty state, Rewards). */
const MASCOT_ROUTES: ReadonlySet<string> = new Set(["/", "/portfolio", "/rewards"]);

function normalizeTrailingSlash(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;
}

export function FloatingMascot() {
  const pathname = usePathname();
  if (!MASCOT_ROUTES.has(normalizeTrailingSlash(pathname))) {
    return null;
  }
  return (
    <>
      {/* Spacer the height of the bubble plus its gap, so the footer can scroll clear of it. */}
      <div aria-hidden="true" className="h-[5.25rem] lg:hidden" />
      <Link
        href={`/#${BOARD_REGIMES_ANCHOR}`}
        aria-label={PHONE_SHELL_COPY.mascotLink}
        className="phone-mascot-bubble fixed right-3.5 bottom-[calc(4.25rem+1rem+env(safe-area-inset-bottom))] z-20 flex size-[4.25rem] items-center justify-center rounded-full border-[2.5px] border-gold-600 shadow-phone-card lg:hidden"
      >
        <Image
          src={SNIBBU_ART.snibbuPfp.image}
          alt=""
          width={54}
          height={54}
          className="size-[3.375rem] rounded-full object-cover"
        />
      </Link>
    </>
  );
}
