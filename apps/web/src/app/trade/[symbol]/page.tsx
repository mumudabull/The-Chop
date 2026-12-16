// File: apps/web/src/app/trade/[symbol]/page.tsx
// Purpose: /trade/[symbol] route. The trade terminal (chart, order ticket, positions) is built in T6, T7 and
// T10; until then this is a placeholder that names the market and carries the leverage risk line required
// on trade screens, under the MarketChip strip (U2). Symbols are checked for shape here (chop-api's pattern) and
// upper-cased; the strip tells the visitor when Imperial does not list the symbol once the market list has loaded.
// Below 1024px the gold phone header (back pill, symbol, regime badge and CHOP grade from the Board's snapshot)
// replaces the title row.

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MarketStrip } from "@/components/markets/market-strip";
import { RoutePlaceholder } from "@/components/page-frame";
import { PhoneTradeHeader } from "@/components/phone/phone-trade-header";
import { RiskLine } from "@/components/ui/compliance-lines";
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
    <>
      <MarketStrip currentSymbol={symbol} />
      <RoutePlaceholder
        title={symbol}
        description={PLACEHOLDER_COPY.tradeDescription(symbol)}
        phoneHeader={<PhoneTradeHeader symbol={symbol} chopResult={chopResult} />}
      >
        <RiskLine />
      </RoutePlaceholder>
    </>
  );
}
