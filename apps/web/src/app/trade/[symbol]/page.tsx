// File: apps/web/src/app/trade/[symbol]/page.tsx
// Purpose: /trade/[symbol] route. Renders the trade terminal: the order ticket (T6) with the market's header figures;
// the MarketChip strip (U2) sits above it; the chart (T10) and positions tables (T7) are honest placeholders until those tasks land. Symbols are checked for
// shape here (chop-api's pattern) and upper-cased; whether the market is listed is read from chop-api by the
// terminal, which shows "not listed on Imperial" for an unknown symbol. The leverage risk line is on the screen.

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MarketStrip } from "@/components/markets/market-strip";
import { TradeTerminal } from "@/components/trade/trade-terminal";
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
      <TradeTerminal key={symbol} symbol={symbol} />
    </>
  );
}
