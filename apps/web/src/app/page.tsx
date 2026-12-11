// File: apps/web/src/app/page.tsx
// Purpose: home page. Until the live Chop board ships (T9) it explains how the CHOP Index labels markets and
// states plainly that trading is not available yet. It shows no market or CHOP data, real or simulated.

import { ChopDisclaimer } from "@/components/chop-disclaimer";
import { RegimeLegend } from "@/components/regime-legend";
import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE } from "@/lib/regimes";

export default function HomePage() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-12">
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">The Chop</h1>
        <p className="max-w-2xl leading-7 text-ink-muted">
          A trading screen where every market carries its CHOP regime, so you can see what kind of
          market it has been before you open the ticket.
        </p>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">How the CHOP Index reads a market</h2>
        <div className="flex max-w-2xl flex-col gap-3 text-sm leading-6 text-ink-muted">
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
        <ChopDisclaimer />
      </section>

      <section className="rounded-lg border bg-surface p-5 text-sm leading-6">
        <p className="font-medium">Trading is not live yet</p>
        <p className="text-ink-muted">
          The market board and order ticket are still being built. Nothing on this page connects a
          wallet or places orders.
        </p>
      </section>
    </div>
  );
}
