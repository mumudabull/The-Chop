// File: apps/web/src/components/phone/phone-market-list.tsx
// Purpose: the Markets list of the gold phone Board (design brief section 2, MarketRow): one tappable row
// per CHOP Index market with a symbol disc, the symbol and its grade name, the grade chip, the score in
// muted tabular type and the regime badge, linking to that market's trade screen. Under the list sit the
// note that grades are not buy or sell signals, the CHOP disclaimer and the time the grades were computed
// in the viewer's zone. A market without a reading keeps its row and says so, so a gap is never hidden.

import { ChevronRight, Info } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChopGradeChip } from "@/components/chop-index/chop-grade-chip";
import { NumberText } from "@/components/ui/number-text";
import { RegimePortrait } from "@/components/ui/regime-portrait";
import { TimeText } from "@/components/ui/time-text";
import { getChopGradeDefinition } from "@/lib/chop-index/chop-grade";
import { CHOP_INDEX_DISCLAIMER } from "@/lib/compliance-copy";
import type { ChopMarketResult } from "@/lib/chop-index/chop-market-reading";
import { CHOP_INDEX_COPY, PHONE_BOARD_COPY } from "@/lib/interface-copy";
import { BOARD_MARKETS_ANCHOR, buildTradePath } from "@/lib/navigation";

export interface PhoneMarketListProps {
  readonly markets: readonly ChopMarketResult[];
  /** When the snapshot was computed, Unix seconds. */
  readonly computedAtUnixSeconds: number;
  /** Rendered above the heading, for example the CHOP Index card for signed-out visitors. */
  readonly leadingContent?: ReactNode;
}

function MarketRow({ result }: { readonly result: ChopMarketResult }) {
  const market = result.status === "ready" ? result.reading.market : result.market;
  const latestDay = result.status === "ready" ? result.reading.latestDay : null;
  const gradeDefinition =
    latestDay?.grade === null || latestDay === null
      ? null
      : getChopGradeDefinition(latestDay.grade);
  return (
    <li className="border-b border-gold-line-soft last:border-b-0">
      <Link
        href={buildTradePath(market.symbol)}
        className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-gold-50"
      >
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-gold-line bg-gold-100 text-phone-meta font-black text-gold-ink"
        >
          {market.symbol.slice(0, 1)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-phone-body font-black text-gold-ink" data-market-symbol="">
            {market.symbol}
          </span>
          <span className="line-clamp-2 text-phone-meta font-bold text-gold-muted">
            {result.status === "ready"
              ? (gradeDefinition?.name ?? CHOP_INDEX_COPY.marketUnavailable)
              : `${CHOP_INDEX_COPY.marketUnavailable}. ${result.reason}`}
          </span>
        </span>
        <ChopGradeChip grade={latestDay?.grade ?? null} />
        <span className="w-10 text-right text-phone-meta font-extrabold text-gold-muted">
          {latestDay !== null && latestDay.score !== null ? (
            <NumberText value={latestDay.score} minimumFractionDigits={1} />
          ) : null}
        </span>
        {latestDay !== null ? (
          <RegimePortrait regime={latestDay.regime} size={34} />
        ) : (
          <span aria-hidden="true" className="size-[2.125rem] shrink-0" />
        )}
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-gold-muted"
          strokeWidth={2.2}
        />
      </Link>
    </li>
  );
}

export function PhoneMarketList({
  markets,
  computedAtUnixSeconds,
  leadingContent,
}: PhoneMarketListProps) {
  return (
    <section
      id={BOARD_MARKETS_ANCHOR}
      aria-labelledby="phone-markets-heading"
      // The sticky 68px top bar would cover the heading after an anchor jump, so the target sits below it.
      className="flex scroll-mt-24 flex-col gap-3"
    >
      {leadingContent}
      <h2 id="phone-markets-heading" className="px-1 text-phone-section font-black text-gold-ink">
        {PHONE_BOARD_COPY.marketsHeading}
      </h2>
      <ul className="overflow-hidden rounded-phone-card border-[1.5px] border-gold-line bg-white shadow-phone-card">
        {markets.map((result) => (
          <MarketRow
            key={result.status === "ready" ? result.reading.market.symbol : result.market.symbol}
            result={result}
          />
        ))}
      </ul>
      <div className="flex flex-col gap-1.5 px-1 text-phone-meta font-bold text-gold-muted">
        <p>{PHONE_BOARD_COPY.gradeNote}</p>
        {/* The CHOP disclaimer (compliance-copy), set in the phone shell's muted gold for contrast on cream. */}
        <p className="flex items-start gap-1.5">
          <Info aria-hidden="true" className="mt-px size-3.5 shrink-0" strokeWidth={2.2} />
          <span>{CHOP_INDEX_DISCLAIMER}</span>
        </p>
        <p>
          {PHONE_BOARD_COPY.updatedPrefix}{" "}
          <TimeText value={computedAtUnixSeconds * 1000} displayFormat="date-time" />
        </p>
      </div>
    </section>
  );
}
