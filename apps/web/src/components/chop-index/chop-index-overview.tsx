// File: apps/web/src/components/chop-index/chop-index-overview.tsx
// Purpose: ChopIndexOverview, the headline CHOP Index grade and score with the crypto and stocks basket
// grades beside it (passdown 2.4 a: "CHOP Index (headline) / Crypto basket / Stocks basket"). A basket
// that is missing a market says which one instead of showing a reweighted number.

import { getChopGradeDefinition } from "@/lib/chop-index/chop-grade";
import type { ChopBasketScore, ChopCompositeScore } from "@/lib/chop-index/chop-index-snapshot";
import { CHOP_INDEX_COPY } from "@/lib/interface-copy";
import { NumberText } from "@/components/ui/number-text";
import { ChopGradeMark } from "./chop-grade-mark";

function CompositeScoreText({ composite }: { readonly composite: ChopCompositeScore }) {
  return <NumberText value={composite.score} minimumFractionDigits={1} />;
}

function BasketTile({ basket }: { readonly basket: ChopBasketScore }) {
  return (
    <div className="flex flex-col gap-3 bg-surface p-4">
      <div className="flex flex-col">
        <h3 className="text-heading">{basket.displayName}</h3>
        <span className="text-caption text-ink-muted">{basket.memberSymbols.join(" · ")}</span>
      </div>
      <div className="flex items-center gap-3">
        <ChopGradeMark grade={basket.grade} showName />
        <span className="ml-auto text-title">
          <CompositeScoreText composite={basket} />
        </span>
      </div>
      {basket.missingSymbols.length > 0 ? (
        <p className="text-caption text-ink-muted">
          {CHOP_INDEX_COPY.basketIncompletePrefix} {basket.missingSymbols.join(", ")}
        </p>
      ) : null}
    </div>
  );
}

export interface ChopIndexOverviewProps {
  readonly headline: ChopCompositeScore;
  readonly baskets: readonly ChopBasketScore[];
}

export function ChopIndexOverview({ headline, baskets }: ChopIndexOverviewProps) {
  const headlineGradeDefinition =
    headline.grade === null ? null : getChopGradeDefinition(headline.grade);
  return (
    <div className="grid gap-px overflow-hidden rounded-card border bg-hairline lg:grid-cols-[1.4fr_1fr_1fr]">
      <div className="flex flex-col gap-4 bg-surface p-4 lg:p-6">
        <h3 className="text-heading">{CHOP_INDEX_COPY.headlineLabel}</h3>
        <div className="flex items-center gap-4">
          <ChopGradeMark grade={headline.grade} size="large" />
          <div className="flex flex-col">
            <span className="text-display">
              <CompositeScoreText composite={headline} />
            </span>
            <span className="text-body text-ink-muted">
              {headlineGradeDefinition?.name ?? CHOP_INDEX_COPY.marketUnavailable}
            </span>
          </div>
        </div>
        <p className="text-caption text-ink-muted">{CHOP_INDEX_COPY.headlineDescription}</p>
      </div>
      {baskets.map((basket) => (
        <BasketTile key={basket.basketId} basket={basket} />
      ))}
    </div>
  );
}
