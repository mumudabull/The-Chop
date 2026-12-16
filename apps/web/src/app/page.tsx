// File: apps/web/src/app/page.tsx
// Purpose: the Board route (/), the default landing page (passdown 2.2). Leads with the CHOP Index: the
// headline and basket grades and each tracked market's A to D CHOP grade, computed on the server from
// daily candles and refreshed every 15 minutes (T8 grading). Below that it explains the regime labels, states
// plainly that trading is not available yet, and lists every Imperial market with live prices (the All markets
// list, U2, loaded in the browser from chop-api). Snibbu art (beach lounger, Study Sidewards) frames the
// explanatory sections; the grade table and the market list carry none. Below 1024px the gold phone layout
// (PhoneBoard: Connect or CHOP Index card, CRAB SEASON promo, CHOP Index Markets list) replaces the hero and the
// CHOP Index section; the regime explainer, the trading notice and the All markets list are shared by both
// layouts.

import { SnibbuArtFigure } from "@/components/art/snibbu-art";
import { ChopIndexSection } from "@/components/chop-index/chop-index-section";
import { AllMarketsSection } from "@/components/markets/all-markets-section";
import { PageContainer } from "@/components/page-frame";
import { PhoneBoard } from "@/components/phone/phone-board";
import { RegimeLegend } from "@/components/regime-legend";
import { loadChopIndexForPage } from "@/lib/chop-index/server-snapshot";
import { BOARD_REGIMES_ANCHOR } from "@/lib/navigation";
import { SNIBBU_ENTRY_SCORE, SNIBBU_EXIT_SCORE } from "@/lib/regimes";

// Incremental static regeneration: serve the cached page and rebuild it in the background at most every
// 15 minutes. Must equal CHOP_INDEX_REVALIDATE_SECONDS; Next.js needs a literal here, not an import.
export const revalidate = 900;

export default async function HomePage() {
  const chopIndexSnapshot = await loadChopIndexForPage();
  return (
    <PageContainer width="wide">
      <PhoneBoard snapshot={chopIndexSnapshot} />

      <section className="hidden items-center gap-6 lg:grid lg:grid-cols-[1fr_18rem]">
        <div className="flex flex-col gap-3">
          <h1 className="text-display">The Chop</h1>
          <p className="max-w-2xl text-body text-ink-muted">
            A trading screen where every market carries its CHOP grade and regime, so you can see
            what kind of market it has been before you open the ticket.
          </p>
        </div>
        <SnibbuArtFigure
          art="bullsRunBearsSleep"
          sizes="(min-width: 1024px) 288px, (min-width: 768px) 240px, 100vw"
          isAboveTheFold
          className="max-w-48 md:max-w-none"
        />
      </section>

      <div className="hidden lg:contents">
        <ChopIndexSection snapshot={chopIndexSnapshot} />
      </div>

      {/* The phone promo card and floating mascot link here; scroll-mt keeps the heading below the sticky bar. */}
      <section id={BOARD_REGIMES_ANCHOR} className="flex scroll-mt-24 flex-col gap-4">
        <h2 className="text-title">How the CHOP Index reads a market</h2>
        <div className="grid items-start gap-6 md:grid-cols-[1fr_13rem] lg:grid-cols-[1fr_15rem]">
          <div className="flex max-w-2xl flex-col gap-3 text-body text-ink-muted">
            <p>
              The Snibbu CHOP Index is a daily score from 0 to 100 of how sideways a market has been
              over the last 14 days. It is the standard Choppiness Index, length 14, on daily
              candles that close at 00:00 UTC.
            </p>
            <p>
              A market enters the Snibbu range at a score of {SNIBBU_ENTRY_SCORE} and stays there
              until the score falls below {SNIBBU_EXIT_SCORE}. A streak counts consecutive finished
              days with the same label; a label change or a Dodo day resets it to one.
            </p>
          </div>
          <SnibbuArtFigure
            art="studySidewards"
            sizes="(min-width: 1024px) 240px, (min-width: 768px) 208px, 100vw"
            className="max-w-60 md:max-w-none"
          />
        </div>
        <RegimeLegend />
      </section>

      <section className="rounded-card border bg-surface p-4 text-body">
        <p className="font-semibold">Trading is not live yet</p>
        <p className="text-ink-muted">
          The order ticket is still being built. You can browse every market below; nothing on this
          page connects a wallet or places orders.
        </p>
      </section>

      <AllMarketsSection />
    </PageContainer>
  );
}
