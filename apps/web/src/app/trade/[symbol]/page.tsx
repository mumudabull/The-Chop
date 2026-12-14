// File: apps/web/src/app/trade/[symbol]/page.tsx
// Purpose: /trade/[symbol] route. The trade terminal (chart, order ticket, positions) is built in T6, T7 and
// T10; until then this is a placeholder that names the market and carries the leverage risk line required
// on trade screens. Symbols are checked for shape only (chop-api's pattern) and upper-cased; whether the
// market is listed is checked once market data is wired into this screen (U2 and T10).

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ChopGradePanel } from "@/components/chop-grade/chop-grade-panel";
import { RoutePlaceholder } from "@/components/page-frame";
import { RiskLine } from "@/components/ui/compliance-lines";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";
import { buildTradePath, normalizeMarketSymbol } from "@/lib/navigation";

interface TradePageProps {
  readonly params: Promise<{ readonly symbol: string }>;
}

/** Decodes the path segment; a malformed escape sequence is treated as not a symbol. */
function decodeSymbolSegment(rawSegment: string): string | null {
  try {
    return normalizeMarketSymbol(decodeURIComponent(rawSegment));
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: TradePageProps): Promise<Metadata> {
  const { symbol: rawSegment } = await params;
  const symbol = decodeSymbolSegment(rawSegment);
  return {
    title:
      symbol === null ? PLACEHOLDER_COPY.notFoundTitle : `${symbol} ${PLACEHOLDER_COPY.tradeTitle}`,
  };
}

export default async function TradePage({ params }: TradePageProps) {
  const { symbol: rawSegment } = await params;
  const symbol = decodeSymbolSegment(rawSegment);
  if (symbol === null) {
    notFound();
  }
  // One address per market: /trade/btc becomes /trade/BTC.
  if (symbol !== rawSegment) {
    redirect(buildTradePath(symbol));
  }
  return (
    <RoutePlaceholder title={symbol} description={PLACEHOLDER_COPY.tradeDescription(symbol)}>
      <ChopGradePanel symbol={symbol} />
      <RiskLine />
    </RoutePlaceholder>
  );
}
