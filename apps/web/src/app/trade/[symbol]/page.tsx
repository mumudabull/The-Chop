// File: apps/web/src/app/trade/[symbol]/page.tsx
// Purpose: /trade/[symbol] route. Renders the trade terminal: the order ticket (T6) with the market's header figures;
// the chart (T10) and positions tables (T7) are honest placeholders until those tasks land. Symbols are checked for
// shape here (chop-api's pattern) and upper-cased; whether the market is listed is read from chop-api by the
// terminal, which shows "not listed on Imperial" for an unknown symbol. Below 1024px the gold phone header (back
// pill, symbol, regime badge and CHOP grade from the Board's snapshot) replaces the title row. The leverage risk
// line is on the screen.

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PhoneTradeHeader } from "@/components/phone/phone-trade-header";
import { TradeTerminal } from "@/components/trade/trade-terminal";
import { CHOP_INDEX_MARKETS } from "@/lib/chop-index/chop-index-markets";
import { loadChopIndexForPage } from "@/lib/chop-index/server-snapshot";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";
import { buildTradePath, normalizeMarketSymbol } from "@/lib/navigation";

// The phone header reads the CHOP snapshot, refreshed on the same 15 minutes as the Board. Must equal
// CHOP_INDEX_REVALIDATE_SECONDS; Next.js needs a literal here, not an import.
export const revalidate = 900;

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
  // Only CHOP Index markets have a grade, so other symbols skip the candle reads entirely.
  const isChopIndexMarket = CHOP_INDEX_MARKETS.some((market) => market.symbol === symbol);
  const chopResult = isChopIndexMarket
    ? ((await loadChopIndexForPage()).markets.find(
        (result) =>
          (result.status === "ready" ? result.reading.market.symbol : result.market.symbol) ===
          symbol,
      ) ?? null)
    : null;
  return (
    <TradeTerminal
      key={symbol}
      symbol={symbol}
      phoneHeader={<PhoneTradeHeader symbol={symbol} chopResult={chopResult} />}
    />
  );
}
