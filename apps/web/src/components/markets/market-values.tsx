"use client";

// File: apps/web/src/components/markets/market-values.tsx
// Purpose: the per-market values shared by the desktop table, the phone rows and the market picker: symbol with
// display name, mark price (with the 120 ms change tint), signed 24h change, signed hourly funding, max leverage,
// category name and the Trade link. All numbers are tabular and neutral in colour (passdown 2.3: sign and arrow
// carry direction, never red or green). Missing values render as "n/a" with a screen reader label.

import Link from "next/link";
import { getButtonClassNames } from "@/components/ui/button";
import { PercentText, PriceText } from "@/components/ui/number-text";
import { joinClassNames } from "@/lib/class-names";
import { MARKET_LIST_COPY } from "@/lib/interface-copy";
import type { Market } from "@/lib/market-list/market-list-response";
import { buildTradePath } from "@/lib/navigation";
import { formatNumber } from "@/lib/number-format";
import { FlashOnChange } from "./flash-on-change";

/** 24h change shows two decimals, as Imperial's own trade screen does. */
const DAILY_CHANGE_FRACTION_DIGITS = 2;
/** Hourly funding is tiny (0.0012%); four decimals keep it readable without rounding it to zero. */
const FUNDING_FRACTION_DIGITS = 4;

export function MarketIdentity({
  market,
  layout = "stacked",
}: {
  readonly market: Pick<Market, "symbol" | "displayName">;
  /** "stacked" puts the name under the symbol (table); "inline" puts it beside (phone rows). */
  readonly layout?: "stacked" | "inline";
}) {
  return (
    <span
      className={joinClassNames(
        "flex min-w-0",
        layout === "stacked" ? "flex-col" : "items-baseline gap-2",
      )}
    >
      <span className="text-body font-semibold text-ink">{market.symbol}</span>
      {market.displayName !== null ? (
        <span className="truncate text-caption text-ink-muted">{market.displayName}</span>
      ) : null}
    </span>
  );
}

export function MarkPriceValue({
  market,
  className,
}: {
  readonly market: Pick<Market, "markPrice" | "priceDecimals">;
  readonly className?: string | undefined;
}) {
  return (
    <FlashOnChange
      value={market.markPrice}
      valueName="mark"
      {...(className === undefined ? {} : { className })}
    >
      <PriceText value={market.markPrice} fractionDigits={market.priceDecimals} />
    </FlashOnChange>
  );
}

export function DailyChangeValue({
  market,
  className,
}: {
  readonly market: Pick<Market, "dailyPriceChangePercent">;
  readonly className?: string | undefined;
}) {
  return (
    <PercentText
      value={market.dailyPriceChangePercent}
      fractionDigits={DAILY_CHANGE_FRACTION_DIGITS}
      isSigned
      {...(className === undefined ? {} : { className })}
    />
  );
}

export function FundingValue({
  market,
  className,
}: {
  readonly market: Pick<Market, "fundingRateHourlyPercent">;
  readonly className?: string | undefined;
}) {
  return (
    <PercentText
      value={market.fundingRateHourlyPercent}
      fractionDigits={FUNDING_FRACTION_DIGITS}
      isSigned
      {...(className === undefined ? {} : { className })}
    />
  );
}

/** Imperial's maximum opening leverage, up to two decimals: "232.46x", "99x". */
export function formatMaxLeverage(maxLeverage: number): string {
  return `${formatNumber(maxLeverage, 0, 2)}x`;
}

export function MaxLeverageValue({
  market,
  className,
}: {
  readonly market: Pick<Market, "maxLeverage">;
  readonly className?: string | undefined;
}) {
  return (
    <span className={joinClassNames("tabular-nums whitespace-nowrap", className)}>
      {formatMaxLeverage(market.maxLeverage)}
    </span>
  );
}

export function categoryName(category: Market["category"]): string {
  return MARKET_LIST_COPY.categoryLabels[category ?? "other"];
}

/** Secondary button-styled link to the market's trade screen, named "Trade BTC" for assistive technology. */
export function TradeMarketLink({
  symbol,
  className,
}: {
  readonly symbol: string;
  readonly className?: string | undefined;
}) {
  return (
    <Link
      href={buildTradePath(symbol)}
      aria-label={MARKET_LIST_COPY.tradeMarketLabel(symbol)}
      className={joinClassNames(getButtonClassNames("secondary", "compact"), className)}
    >
      {MARKET_LIST_COPY.tradeAction}
    </Link>
  );
}
