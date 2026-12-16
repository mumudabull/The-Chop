// File: apps/web/src/components/phone/chop-index-card.tsx
// Purpose: ChopIndexCard, the headline CHOP Index on the gold phone Board (design brief section 2): a 64px
// grade tile, the CHOP INDEX kicker, "grade name, score" and the basket line, with Snibbu on the right.
// When a market in the index has no score the headline is blank (the index is never reweighted), so the
// card names the markets it is waiting on instead of a number. Grades describe choppiness, not a side.

import Image from "next/image";
import { SNIBBU_ART } from "@/components/art/snibbu-art";
import { NumberText } from "@/components/ui/number-text";
import { getChopGradeDefinition } from "@/lib/chop-index/chop-grade";
import type { ChopBasketScore, ChopCompositeScore } from "@/lib/chop-index/chop-index-snapshot";
import { CHOP_INDEX_COPY, PHONE_BOARD_COPY } from "@/lib/interface-copy";
import { ChopGradeChip } from "@/components/chop-index/chop-grade-chip";

export interface ChopIndexCardProps {
  readonly headline: ChopCompositeScore;
  readonly baskets: readonly ChopBasketScore[];
}

export function ChopIndexCard({ headline, baskets }: ChopIndexCardProps) {
  const gradeDefinition = headline.grade === null ? null : getChopGradeDefinition(headline.grade);
  const missingSymbols = baskets.flatMap((basket) => basket.missingSymbols);
  return (
    <section
      aria-labelledby="phone-chop-index-title"
      className="relative flex items-center gap-4 overflow-hidden rounded-phone-card border-[1.5px] border-gold-line bg-white p-4 shadow-phone-card"
    >
      <ChopGradeChip grade={headline.grade} size="tile" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h2
          id="phone-chop-index-title"
          className="text-phone-meta font-black tracking-wide text-gold-muted uppercase"
        >
          {PHONE_BOARD_COPY.chopIndexKicker}
        </h2>
        <p className="text-phone-section font-black text-gold-ink">
          {gradeDefinition === null || headline.score === null ? (
            CHOP_INDEX_COPY.marketUnavailable
          ) : (
            <>
              {gradeDefinition.name},{" "}
              <NumberText value={headline.score} minimumFractionDigits={1} />
            </>
          )}
        </p>
        <p className="text-phone-meta font-bold text-gold-muted">
          {missingSymbols.length > 0 && headline.score === null
            ? `${PHONE_BOARD_COPY.chopIndexWaiting} ${missingSymbols.join(", ")}`
            : PHONE_BOARD_COPY.chopIndexBasket}
        </p>
      </div>
      <Image
        src={SNIBBU_ART.snibbuPfp.image}
        alt=""
        width={56}
        height={56}
        className="size-14 shrink-0 rounded-full border-2 border-white object-cover shadow-phone-pill"
      />
    </section>
  );
}
