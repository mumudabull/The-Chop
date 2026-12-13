// File: apps/web/src/app/page.tsx
// Purpose: the Board route (/), the default landing page (passdown 2.2). It lists every Imperial market with live
// prices (the All markets list, U2). Until the CHOP Regime Radar ships (T9) it also explains how the CHOP Index
// labels markets and states plainly that trading is not available yet. It shows no CHOP data, real or simulated.

import { AllMarketsSection } from "@/components/markets/all-markets-section";
import { PageContainer } from "@/components/page-frame";
import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { RegimeLegend } from "@/components/regime-legend";
import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE } from "@/lib/regimes";

export default function HomePage() {
  return (
    <PageContainer width="wide">
      <section className="flex flex-col gap-3">
        <h1 className="text-display">The Chop</h1>
        <p className="max-w-2xl text-body text-ink-muted">
          A trading screen where every market carries its CHOP regime, so you can see what kind of
          market it has been before you open the ticket.
        </p>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-title">How the CHOP Index reads a market</h2>
        <div className="flex max-w-2xl flex-col gap-3 text-body text-ink-muted">
          <p>
            The Snibbu CHOP Index is a daily score from 0 to 100 of how sideways a market has been
            over the last 14 days. It is the standard Choppiness Index, length 14, on daily candles
            that close at 00:00 UTC.
          </p>
          <p>
            A market enters the Snibbu range at a score of {SNIBBU_ENTRY_SCORE} and stays there
            until the score falls below {SNIBBU_EXIT_SCORE}. A streak counts consecutive finished
            days with the same label; a label change or a Dodo day resets it to one.
          </p>
        </div>
        <RegimeLegend />
        <DisclaimerLine />
      </section>

      <section className="rounded-card border bg-surface p-4 text-body">
        <p className="font-semibold">Trading is not live yet</p>
        <p className="text-ink-muted">
          The CHOP board and the order ticket are still being built. You can browse every market
          below; nothing on this page places orders.
        </p>
      </section>

      <AllMarketsSection />
    </PageContainer>
  );
}
