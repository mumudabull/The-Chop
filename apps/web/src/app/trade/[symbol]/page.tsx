// File: apps/web/src/app/trade/[symbol]/page.tsx
// Purpose: /trade/[symbol] route. The trade terminal (chart, order ticket, positions) is built in T6, T7 and
// T10; until then this is a placeholder that names the market and carries the leverage risk line required
// on trade screens, under the MarketChip strip (U2). Symbols are checked for shape here (chop-api's pattern) and
// upper-cased; the strip tells the visitor when Imperial does not list the symbol once the market list has loaded.

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MarketStrip } from "@/components/markets/market-strip";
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
    <>
      <MarketStrip currentSymbol={symbol} />
      <RoutePlaceholder title={symbol} description={PLACEHOLDER_COPY.tradeDescription(symbol)}>
        <RiskLine />
      </RoutePlaceholder>
    </>
  );
}
