// File: apps/web/src/app/portfolio/page.tsx
// Purpose: /portfolio route placeholder. Positions, orders, history, the risk strip and guardrails are built
// in T7 after wallet sign-in (T4); this page states that plainly and shows no positions, real or sample.

import type { Metadata } from "next";
import { CHOP_ART } from "@/components/chop-grade/art";
import { ChopArt } from "@/components/chop-grade/chop-art";
import { RoutePlaceholder } from "@/components/page-frame";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";

export const metadata: Metadata = { title: PLACEHOLDER_COPY.portfolioTitle };

export default function PortfolioPage() {
  return (
    <RoutePlaceholder
      title={PLACEHOLDER_COPY.portfolioTitle}
      description={PLACEHOLDER_COPY.portfolioDescription}
    >
      <ChopArt piece={CHOP_ART.laptop} className="mx-auto h-auto w-full max-w-xs" sizes="320px" />
    </RoutePlaceholder>
  );
}
