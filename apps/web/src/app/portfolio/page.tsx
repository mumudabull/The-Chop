// File: apps/web/src/app/portfolio/page.tsx
// Purpose: /portfolio route placeholder. Positions, orders, history, the risk strip and guardrails are built
// in T7 after wallet sign-in (T4); this page states that plainly and shows no positions, real or sample.

import type { Metadata } from "next";
import { RoutePlaceholder } from "@/components/page-frame";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";

export const metadata: Metadata = { title: PLACEHOLDER_COPY.portfolioTitle };

export default function PortfolioPage() {
  return (
    <RoutePlaceholder
      title={PLACEHOLDER_COPY.portfolioTitle}
      art="laptop"
      description={PLACEHOLDER_COPY.portfolioDescription}
    />
  );
}
