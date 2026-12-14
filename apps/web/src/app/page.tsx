// File: apps/web/src/app/page.tsx
// Purpose: the Board route (/), the default landing page (passdown 2.2). Until the CHOP Regime Radar ships
// (T9) it explains how the CHOP Index labels markets and states plainly that trading is not available yet.
// It shows no market or CHOP data, real or simulated.

import { ChopGradeFeature } from "@/components/chop-grade/chop-grade-feature";
import { PageContainer } from "@/components/page-frame";

export default function HomePage() {
  return (
    <PageContainer>
      <section className="flex flex-col gap-3">
        <h1 className="text-display">The Chop</h1>
        <p className="max-w-2xl text-body text-ink-muted">
          A trading screen where every market carries its CHOP regime, so you can see what kind of
          market it has been before you open the ticket.
        </p>
      </section>

      <ChopGradeFeature />

      <section className="rounded-card border bg-surface p-4 text-body">
        <p className="font-semibold">Trading is not live yet</p>
        <p className="text-ink-muted">
          The market board and order ticket are still being built. Nothing on this page connects a
          wallet or places orders.
        </p>
      </section>
    </PageContainer>
  );
}
