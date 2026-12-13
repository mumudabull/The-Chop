// File: apps/web/src/app/trade/page.tsx
// Purpose: /trade with no market chosen. Passdown 2.2: open the last visited market, else BTC. Remembering the
// last visited market comes with the trade terminal (T10); until then this redirects to the default symbol.

import { redirect } from "next/navigation";
import { buildTradePath, DEFAULT_TRADE_SYMBOL } from "@/lib/navigation";

export default function TradeIndexPage(): never {
  redirect(buildTradePath(DEFAULT_TRADE_SYMBOL));
}
