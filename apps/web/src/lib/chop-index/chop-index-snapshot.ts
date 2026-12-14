// File: apps/web/src/lib/chop-index/chop-index-snapshot.ts
// Purpose: combines the seven market readings into the CHOP Index snapshot the Board shows: each basket's
// score (the plain average of its markets) and the headline score (half crypto, half stocks, plan
// section 1), each with its A to D grade. A basket or the headline is only scored when every market in it
// has a reading, so a missing market never silently reweights the index.

import { gradeForChopScore, type ChopGradeLetter } from "./chop-grade";
import {
  CHOP_BASKET_DISPLAY_ORDER,
  CHOP_BASKETS,
  CHOP_INDEX_MARKETS,
  type ChopBasketId,
  type ChopIndexMarket,
} from "./chop-index-markets";
import type { ChopMarketResult } from "./chop-market-reading";

export interface ChopCompositeScore {
  /** 0 to 100, or null when a member market has no score. */
  readonly score: number | null;
  readonly grade: ChopGradeLetter | null;
}

export interface ChopBasketScore extends ChopCompositeScore {
  readonly basketId: ChopBasketId;
  readonly displayName: string;
  readonly memberSymbols: readonly string[];
  /** Members that are missing or have no score, so the interface can say why the basket is blank. */
  readonly missingSymbols: readonly string[];
}

export interface ChopIndexSnapshot {
  /** When the snapshot was computed, Unix seconds. */
  readonly computedAtUnixSeconds: number;
  readonly headline: ChopCompositeScore;
  readonly baskets: readonly ChopBasketScore[];
  /** One result per index market, in CHOP_INDEX_MARKETS order. */
  readonly markets: readonly ChopMarketResult[];
}

function resultSymbol(result: ChopMarketResult): string {
  return result.status === "ready" ? result.reading.market.symbol : result.market.symbol;
}

function latestScoreOf(result: ChopMarketResult | undefined): number | null {
  return result?.status === "ready" ? result.reading.latestDay.score : null;
}

function toComposite(score: number | null): ChopCompositeScore {
  return { score, grade: score === null ? null : gradeForChopScore(score).letter };
}

function scoreBasket(
  basketId: ChopBasketId,
  resultsBySymbol: ReadonlyMap<string, ChopMarketResult>,
  markets: readonly ChopIndexMarket[],
): ChopBasketScore {
  const memberSymbols = markets
    .filter((market) => market.basket === basketId)
    .map((market) => market.symbol);
  const memberScores = memberSymbols.map((symbol) => latestScoreOf(resultsBySymbol.get(symbol)));
  const missingSymbols = memberSymbols.filter(
    (_symbol, memberIndex) => memberScores[memberIndex] === null,
  );
  const basketScore =
    missingSymbols.length === 0 && memberScores.length > 0
      ? memberScores.reduce<number>((runningSum, score) => runningSum + (score ?? 0), 0) /
        memberScores.length
      : null;
  return {
    basketId,
    displayName: CHOP_BASKETS[basketId].displayName,
    memberSymbols,
    missingSymbols,
    ...toComposite(basketScore),
  };
}

export function buildChopIndexSnapshot(
  marketResults: readonly ChopMarketResult[],
  computedAtUnixSeconds: number,
  markets: readonly ChopIndexMarket[] = CHOP_INDEX_MARKETS,
): ChopIndexSnapshot {
  const resultsBySymbol = new Map(marketResults.map((result) => [resultSymbol(result), result]));
  const baskets = CHOP_BASKET_DISPLAY_ORDER.map((basketId) =>
    scoreBasket(basketId, resultsBySymbol, markets),
  );
  const everyBasketScored = baskets.every((basket) => basket.score !== null);
  const headlineScore = everyBasketScored
    ? baskets.reduce(
        (runningSum, basket) =>
          runningSum + (basket.score ?? 0) * CHOP_BASKETS[basket.basketId].headlineWeight,
        0,
      )
    : null;
  const orderedResults = markets
    .map((market) => resultsBySymbol.get(market.symbol))
    .filter((result): result is ChopMarketResult => result !== undefined);
  return {
    computedAtUnixSeconds,
    headline: toComposite(headlineScore),
    baskets,
    markets: orderedResults,
  };
}
