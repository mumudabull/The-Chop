"use client";

// File: apps/web/src/components/trade/trade-terminal.tsx
// Purpose: the /trade/[symbol] screen as T6 delivers it: the market's header figures and status banners, honest
// placeholders where the chart (T10) and positions tables (T7) will go, and the order ticket. From 1024 px the ticket
// is a column on the right (340 px, 344 px from 1280, 360 px from 1440, passdown 2.7); below 1024 px a sticky Long and
// Short bar above the tab bar opens the ticket in a bottom sheet with that direction chosen (passdown 2.4 b, phone).
// One controller feeds whichever ticket is showing, so there is one quote refresher and one draft. Signed out, the
// ticket stays visible and fillable; signed in, it sits behind the eligibility gate (TradingGate). Below 1024 px the
// gold phone header (back pill, symbol, CHOP grade), passed in by the page, replaces the symbol title; the market's
// figures stay underneath it.

import { CircleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { TradingGate, useHasConfirmedEligibility } from "@/components/auth/trading-gate";
import { Banner } from "@/components/ui/banner";
import { BottomSheet } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DisclaimerLine, RiskLine } from "@/components/ui/compliance-lines";
import { ErrorState } from "@/components/ui/error-state";
import { PercentText } from "@/components/ui/number-text";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { STATUS_BANNER_COPY } from "@/lib/interface-copy";
import { ORDER_TICKET_COPY, TRADE_SCREEN_COPY } from "@/lib/trading/order-ticket-copy";
import { formatLeverage, ticketMaximumLeverage } from "@/lib/trading/order-ticket-math";
import { formatTicketPrice, formatUsd } from "@/lib/trading/ticket-format";
import type { MarketHalt, TradeMarket } from "@/lib/trading/trading-api";
import { OrderTicketBody, OrderTicketFooter } from "./order-ticket/order-ticket";
import { useOrderTicket, type OrderTicketController } from "./order-ticket/use-order-ticket";

/** The ticket column appears at Tailwind's lg breakpoint (1024 px). */
const DESKTOP_MEDIA_QUERY = "(min-width: 64rem)";

export interface TradeTerminalProps {
  readonly symbol: string;
  /** The gold phone shell's header, shown below 1024 px in place of the symbol title. */
  readonly phoneHeader?: ReactNode;
}

export function TradeTerminal({ symbol, phoneHeader }: TradeTerminalProps) {
  const controller = useOrderTicket(symbol);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const { market, session } = controller;
  const hasConfirmedEligibility = useHasConfirmedEligibility(
    session.status === "signed_in" ? session.wallet : null,
  );
  // The sheet's sticky footer sits outside TradingGate's subtree, so it shows only when the gate would show the ticket.
  const isSheetFooterAllowed =
    session.status === "signed_out" || (session.status === "signed_in" && hasConfirmedEligibility);

  // The sheet belongs to the phone layout; widening the window past 1024 px closes it (the column takes over).
  useEffect(() => {
    const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
    function handleChange(event: MediaQueryListEvent): void {
      if (event.matches) {
        setIsSheetOpen(false);
      }
    }
    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  if (
    market.status === "failed" &&
    market.data === null &&
    market.failure?.code === "MARKET_NOT_FOUND"
  ) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-8 lg:px-6">
        <ErrorState title={TRADE_SCREEN_COPY.marketNotFound(symbol)} headingLevel={2} />
      </div>
    );
  }

  function openSheet(side: "long" | "short"): void {
    controller.edit({ side, orderType: "market" });
    setIsSheetOpen(true);
  }

  return (
    <div className="mx-auto flex w-full max-w-[90rem] flex-col gap-4 px-4 py-4 pb-28 lg:px-6 lg:pb-6">
      {phoneHeader !== undefined ? <div className="lg:hidden">{phoneHeader}</div> : null}
      <MarketHeader controller={controller} hasPhoneHeader={phoneHeader !== undefined} />
      <MarketBanners market={market.data?.market ?? null} halt={controller.halt} symbol={symbol} />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <PlaceholderPanel
            title={TRADE_SCREEN_COPY.chartTitle}
            body={TRADE_SCREEN_COPY.chartNotBuilt}
          >
            <DisclaimerLine />
          </PlaceholderPanel>
          <PlaceholderPanel
            title={TRADE_SCREEN_COPY.positionsTitle}
            body={TRADE_SCREEN_COPY.positionsNotBuilt}
          />
          <RiskLine />
        </div>

        <aside
          aria-label={ORDER_TICKET_COPY.heading}
          className="hidden w-ticket-drawer shrink-0 flex-col gap-4 rounded-card border border-hairline bg-surface p-4 lg:flex xl:w-ticket-compact 2xl:w-ticket"
        >
          <GatedTicket controller={controller}>
            <OrderTicketBody controller={controller} layout="column" />
            <OrderTicketFooter controller={controller} layout="column" />
          </GatedTicket>
        </aside>
      </div>

      <div
        role="group"
        aria-label={ORDER_TICKET_COPY.mobileActionsLabel}
        className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 grid grid-cols-2 gap-3 border-t border-hairline bg-surface px-4 py-2 lg:hidden"
      >
        <Button
          variant="secondary"
          className="h-12"
          onClick={() => {
            openSheet("long");
          }}
        >
          {ORDER_TICKET_COPY.mobileOpenLong}
        </Button>
        <Button
          variant="secondary"
          className="h-12"
          onClick={() => {
            openSheet("short");
          }}
        >
          {ORDER_TICKET_COPY.mobileOpenShort}
        </Button>
      </div>

      <BottomSheet
        isOpen={isSheetOpen}
        onOpenChange={setIsSheetOpen}
        title={ORDER_TICKET_COPY.mobileSheetTitle(symbol)}
        isDismissible={!controller.isConfirming}
        footer={
          isSheetOpen && isSheetFooterAllowed ? (
            <OrderTicketFooter controller={controller} layout="sheet" />
          ) : undefined
        }
      >
        {isSheetOpen ? (
          <GatedTicket controller={controller}>
            <OrderTicketBody controller={controller} layout="sheet" />
          </GatedTicket>
        ) : null}
      </BottomSheet>
    </div>
  );
}

/**
 * Signed out, the ticket is shown as is (passdown 2.4 b: visible and fillable, the button connects a wallet). Signed
 * in or expired, it goes through TradingGate: the eligibility statements first, and an inert ticket behind the
 * re-sign sheet when the session ends, so the draft survives signing again.
 */
function GatedTicket({
  controller,
  children,
}: {
  readonly controller: OrderTicketController;
  readonly children: ReactNode;
}) {
  if (controller.session.status === "signed_out") {
    return <>{children}</>;
  }
  return <TradingGate>{children}</TradingGate>;
}

function MarketHeader({
  controller,
  hasPhoneHeader,
}: {
  readonly controller: OrderTicketController;
  /** When the phone header shows the symbol below 1024 px, this title shows from 1024 px only. */
  readonly hasPhoneHeader: boolean;
}) {
  const { market, symbol } = controller;
  const marketView = market.data?.market ?? null;
  const titleClassName = hasPhoneHeader ? "hidden text-title lg:block" : "text-title";

  if (marketView === null) {
    if (market.status === "failed") {
      return (
        <header className="flex flex-col gap-2">
          <h1 className={titleClassName}>{symbol}</h1>
          <Banner tone="notice" title={TRADE_SCREEN_COPY.marketLoadFailed}>
            {market.failure?.message}
          </Banner>
        </header>
      );
    }
    return (
      <header className="flex flex-col gap-2">
        <h1 className={titleClassName}>{symbol}</h1>
        <SkeletonGroup label={symbol} className="flex gap-4">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6 w-24" />
        </SkeletonGroup>
      </header>
    );
  }

  return (
    <header className="flex flex-col gap-2 md:flex-row md:items-baseline md:gap-6">
      <h1 className={titleClassName}>{marketView.symbol}</h1>
      <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-body">
        <HeaderFigure label={TRADE_SCREEN_COPY.markPrice}>
          <span className="text-price-lg tabular-nums">
            {marketView.markPrice === null
              ? "-"
              : formatTicketPrice(marketView.markPrice, marketView.priceDecimals)}
          </span>
        </HeaderFigure>
        <HeaderFigure label={TRADE_SCREEN_COPY.dailyChange}>
          <PercentText value={marketView.dailyPriceChangePercent} fractionDigits={2} isSigned />
        </HeaderFigure>
        <HeaderFigure label={TRADE_SCREEN_COPY.fundingHourly}>
          <PercentText
            value={marketView.fundingRateHourlyPercent}
            fractionDigits={4}
            isSigned
            className="text-ink-muted"
          />
        </HeaderFigure>
        <HeaderFigure label={TRADE_SCREEN_COPY.maximumLeverage}>
          {formatLeverage(ticketMaximumLeverage(marketView.maxLeverage))}
        </HeaderFigure>
        <HeaderFigure label={TRADE_SCREEN_COPY.minimumOrder}>
          {formatUsd(marketView.minOrderUsd)} USD
        </HeaderFigure>
      </dl>
    </header>
  );
}

function HeaderFigure({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

/** Halt, backup liquidity, maintenance and reduce-only banners (passdown 2.6, additional status states). */
function MarketBanners({
  market,
  halt,
  symbol,
}: {
  readonly market: TradeMarket | null;
  readonly halt: MarketHalt | null;
  readonly symbol: string;
}) {
  const banners: ReactNode[] = [];
  if (halt?.halted === true && !halt.warehoused) {
    banners.push(
      <Banner key="halted" tone="critical" title={STATUS_BANNER_COPY.haltedTitle}>
        {STATUS_BANNER_COPY.halted}
      </Banner>,
    );
  } else if (halt?.halted === true && halt.planned) {
    banners.push(
      <Banner key="maintenance" tone="notice" title={STATUS_BANNER_COPY.maintenanceTitle}>
        {STATUS_BANNER_COPY.maintenance}
      </Banner>,
    );
  }
  if (halt?.failover === true) {
    banners.push(
      <Banner key="failover" tone="info" title={STATUS_BANNER_COPY.backupLiquidityTitle}>
        {STATUS_BANNER_COPY.backupLiquidity}
      </Banner>,
    );
  }
  if (market?.reduceOnly === true) {
    banners.push(
      <Banner key="reduce-only" tone="notice" title={TRADE_SCREEN_COPY.reduceOnlyTitle}>
        {TRADE_SCREEN_COPY.reduceOnlyBody(symbol)}
      </Banner>,
    );
  }
  return banners.length > 0 ? <div className="flex flex-col gap-2">{banners}</div> : null;
}

function PlaceholderPanel({
  title,
  body,
  children,
}: {
  readonly title: string;
  readonly body: string;
  readonly children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-hairline bg-surface p-4">
      <h2 className="text-heading text-ink">{title}</h2>
      <p className="flex items-center gap-2 text-body text-ink-muted">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
        {body}
      </p>
      {children}
    </section>
  );
}
