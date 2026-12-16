// File: apps/web/src/components/phone/phone-trade-header.tsx
// Purpose: PhoneTradeHeader, the top of /trade/[symbol] in the gold phone shell (design brief section 2,
// TradeHeader): a back pill to the Board, the symbol as the page heading, and a meta row with the small
// regime badge, the grade chip ("A 64.2") and the grade name from the Board's CHOP snapshot. This is the
// only art allowed on a trade screen. The mark price, timeframe chips, chart and ticket join this header
// with the trade terminal (T6, T10); until then the header says the screen is not built yet rather than
// showing controls that do nothing.

import { ChevronLeft, Construction } from "lucide-react";
import Link from "next/link";
import { NumberText } from "@/components/ui/number-text";
import { RegimePortrait } from "@/components/ui/regime-portrait";
import { getChopGradeDefinition } from "@/lib/chop-index/chop-grade";
import type { ChopMarketResult } from "@/lib/chop-index/chop-market-reading";
import { joinClassNames } from "@/lib/class-names";
import { CHOP_INDEX_COPY, PHONE_SHELL_COPY, PLACEHOLDER_COPY } from "@/lib/interface-copy";

export interface PhoneTradeHeaderProps {
  readonly symbol: string;
  /** This market's CHOP result, or null when the market is not in the CHOP Index. */
  readonly chopResult: ChopMarketResult | null;
}

function GradeMeta({ chopResult }: { readonly chopResult: ChopMarketResult | null }) {
  const latestDay = chopResult?.status === "ready" ? chopResult.reading.latestDay : null;
  const grade = latestDay?.grade ?? null;
  if (latestDay === null || grade === null || latestDay.score === null) {
    return (
      <p className="text-phone-meta font-bold text-ink-muted">
        {CHOP_INDEX_COPY.marketUnavailable}
      </p>
    );
  }
  const gradeDefinition = getChopGradeDefinition(grade);
  return (
    <p className="flex items-center gap-2 text-phone-meta font-extrabold text-ink">
      <RegimePortrait regime={latestDay.regime} size={22} />
      <span
        className={joinClassNames(
          "inline-flex h-6 items-center gap-1 rounded-phone-chip border-[1.5px] border-gold-line px-2 font-black",
          grade === "A" ? "bg-regime-snibbu text-gold-ink" : "bg-surface text-ink",
        )}
      >
        <span className="sr-only">CHOP grade </span>
        {gradeDefinition.letter}
        <NumberText value={latestDay.score} minimumFractionDigits={1} />
      </span>
      <span className="text-ink-muted">{gradeDefinition.name}</span>
    </p>
  );
}

export function PhoneTradeHeader({ symbol, chopResult }: PhoneTradeHeaderProps) {
  return (
    <div className="flex items-center gap-3">
      <Link
        href="/"
        aria-label={PHONE_SHELL_COPY.backToBoard}
        className="flex size-10 shrink-0 items-center justify-center rounded-phone-pill border-[1.5px] border-gold-line bg-surface text-ink shadow-phone-pill"
      >
        <ChevronLeft aria-hidden="true" className="size-5" strokeWidth={2.2} />
      </Link>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-phone-symbol font-black text-ink">{symbol}</h1>
          <span className="inline-flex h-6 items-center gap-1 rounded-phone-chip border-[1.5px] border-gold-line bg-surface-raised px-2 text-phone-meta font-extrabold text-ink-muted">
            <Construction aria-hidden="true" className="size-3.5" strokeWidth={2.2} />
            {PLACEHOLDER_COPY.notBuiltYet}
          </span>
        </div>
        <GradeMeta chopResult={chopResult} />
      </div>
    </div>
  );
}
