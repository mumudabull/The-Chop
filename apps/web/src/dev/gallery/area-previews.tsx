"use client";

// File: apps/web/src/dev/gallery/area-previews.tsx
// Purpose: DEVELOPMENT ONLY. Layout previews of each passdown 2.6 area (Board table, CHOP scale, chart,
// ticket, positions, orders and history, deposit and withdraw, rewards, transparency, session) built from
// U0 primitives and fixtures. They exist to prove every loading, empty, disconnected, error and
// rate-limited state renders with the right copy; the real components arrive in their T and U tasks.

import {
  ArrowLeftRight,
  CandlestickChart,
  ChartNoAxesColumn,
  Gift,
  Timer,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { DisclaimerLine, RiskLine } from "@/components/ui/compliance-lines";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { NumberText, PercentText, PriceText, SignedNumberText } from "@/components/ui/number-text";
import { RegimeBadge } from "@/components/ui/regime-badge";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import { AsOfText } from "@/components/ui/time-text";
import {
  FIXTURE_AS_OF_MS,
  FIXTURE_MARKET_ROWS,
  FIXTURE_ORDER_ROWS,
  FIXTURE_POSITION_ROWS,
  FIXTURE_RETRY_SECONDS,
  FIXTURE_TRANSPARENCY_ROWS,
  FIXTURE_VERBATIM_ERROR_TEXT,
} from "@/dev/fixtures/gallery-fixtures";
import {
  CONNECT_COPY,
  EMPTY_STATE_COPY,
  ERROR_STATE_COPY,
  RATE_LIMIT_COPY,
  REWARDS_COPY,
  TICKET_COPY,
} from "@/lib/interface-copy";
import { PreviewTable, type PreviewColumn } from "./preview-table";

/** Retry handlers in the gallery do nothing: there is no request to repeat. */
function noOperation(): void {
  return undefined;
}

/** Rate-limit indicator standing in for the U1 DataChip. */
export function RateLimitedChip() {
  return <Chip icon={Timer}>{RATE_LIMIT_COPY.retryingIn(FIXTURE_RETRY_SECONDS)}</Chip>;
}

export function ConnectPrompt({ title }: { readonly title: string }) {
  return (
    <EmptyState
      icon={Wallet}
      headingLevel={4}
      title={title}
      primaryAction={<Button leadingIcon={Wallet}>{CONNECT_COPY.connectWallet}</Button>}
      secondaryAction={<Button variant="secondary">{CONNECT_COPY.exploreMarkets}</Button>}
    />
  );
}

/* Board table ------------------------------------------------------------------------------------- */

const BOARD_COLUMNS: readonly PreviewColumn[] = [
  { header: "Market" },
  { header: "CHOP", isNumeric: true },
  { header: "Regime" },
  { header: "Mark", isNumeric: true },
  { header: "24h", isNumeric: true },
  { header: "Funding", isNumeric: true },
  { header: "Trade" },
];

function boardRows() {
  return FIXTURE_MARKET_ROWS.map((market) => [
    <span key="market" className="inline-flex items-center gap-2 font-medium">
      {market.symbol}
      {market.isMarketClosed ? <Chip>Market closed</Chip> : null}
    </span>,
    <NumberText key="chop" value={market.chopScore} minimumFractionDigits={1} />,
    <RegimeBadge key="regime" regime={market.regime} size={20} streakDays={market.streakDays} />,
    <PriceText key="mark" value={market.markPrice} fractionDigits={market.priceFractionDigits} />,
    <PercentText key="change" value={market.changePercent24h} isSigned />,
    <PercentText key="funding" value={market.fundingPercent} fractionDigits={3} isSigned />,
    <Button key="trade" size="compact" variant="secondary" aria-label={`Trade ${market.symbol}`}>
      Trade
    </Button>,
  ]);
}

export function BoardTablePreview({
  state,
}: {
  readonly state: "loading" | "error" | "rate-limited";
}) {
  switch (state) {
    case "loading":
      return (
        <PreviewTable
          caption="CHOP markets, loading"
          columns={BOARD_COLUMNS}
          skeletonRowCount={7}
        />
      );
    case "error":
      return (
        <div className="flex flex-col gap-2">
          <Banner
            tone="notice"
            title={ERROR_STATE_COPY.marketData}
            action={
              <Button variant="secondary" size="compact" onClick={noOperation}>
                {ERROR_STATE_COPY.retry}
              </Button>
            }
          >
            {ERROR_STATE_COPY.lastKnownValues} <AsOfText value={FIXTURE_AS_OF_MS} />
          </Banner>
          <PreviewTable
            caption="CHOP markets, last known values"
            columns={BOARD_COLUMNS}
            rows={boardRows()}
            isDimmed
            hasStickyActionColumn
          />
        </div>
      );
    case "rate-limited":
      return (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <AsOfText value={FIXTURE_AS_OF_MS} />
            <RateLimitedChip />
          </div>
          <PreviewTable
            caption="CHOP markets, refresh slowed"
            columns={BOARD_COLUMNS}
            rows={boardRows()}
            hasStickyActionColumn
          />
        </div>
      );
  }
}

/* CHOP scale --------------------------------------------------------------------------------------- */

export function ChopScaleLoadingPreview() {
  return (
    <SkeletonGroup label="CHOP scale" className="flex flex-col gap-3">
      <Skeleton className="h-10 w-24" />
      <Skeleton className="h-2 w-full" />
      <Skeleton className="h-3 w-1/2" />
    </SkeletonGroup>
  );
}

/* Chart -------------------------------------------------------------------------------------------- */

export function ChartFramePreview({ state }: { readonly state: "loading" | "rate-limited" }) {
  return (
    <div className="flex flex-col gap-2">
      {state === "rate-limited" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-ink-muted">{RATE_LIMIT_COPY.liveUpdatesPaused}</p>
          <RateLimitedChip />
        </div>
      ) : null}
      {/* Grey frame only: the gallery never draws fake candles. */}
      {state === "loading" ? (
        <SkeletonGroup label="chart">
          <div className="h-40 rounded-card border border-hairline bg-canvas" />
        </SkeletonGroup>
      ) : (
        <div className="flex h-40 items-center justify-center rounded-card border border-hairline bg-canvas text-caption text-ink-muted">
          <CandlestickChart aria-hidden="true" className="mr-2 size-4" strokeWidth={1.5} />
          Last chart kept in place (PriceChart arrives in T10)
        </div>
      )}
      <DisclaimerLine />
    </div>
  );
}

export function ChartEmptyPreview() {
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-card border border-hairline bg-canvas">
        <EmptyState
          icon={ChartNoAxesColumn}
          headingLevel={4}
          title={EMPTY_STATE_COPY.chartNoCandles}
        />
      </div>
      <DisclaimerLine />
    </div>
  );
}

/* Ticket ------------------------------------------------------------------------------------------- */

interface TicketPreviewProps {
  readonly state: "loading" | "disconnected" | "error" | "refusal" | "rate-limited";
}

function TicketReviewRow({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-body">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

export function TicketPreview({ state }: TicketPreviewProps) {
  const isLoading = state === "loading";
  const isDisconnected = state === "disconnected";
  return (
    <div className="flex w-full max-w-ticket flex-col gap-3 rounded-card border border-hairline bg-surface p-4">
      <h4 className="text-heading">Order ticket</h4>
      {isLoading ? (
        <SkeletonGroup label="order review" className="flex flex-col gap-2">
          {Array.from({ length: 5 }, (_unused, rowIndex) => (
            <div key={rowIndex} className="flex justify-between">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </SkeletonGroup>
      ) : (
        <dl className="flex flex-col gap-2">
          <TicketReviewRow label="Position size">
            <NumberText value={2000} unit="USDC" />
          </TicketReviewRow>
          <TicketReviewRow label="Entry (est.)">
            <PriceText value={64215.0} fractionDigits={1} />
          </TicketReviewRow>
          <TicketReviewRow label="Liquidation">
            <PriceText value={58420.0} fractionDigits={1} />
          </TicketReviewRow>
          <TicketReviewRow label="Imperial fee">
            {isDisconnected ? (
              <span className="text-ink-muted">{CONNECT_COPY.connectToSeeExactFees}</span>
            ) : (
              <NumberText value={0.2} minimumFractionDigits={2} unit="USDC" />
            )}
          </TicketReviewRow>
          <TicketReviewRow label="The Chop fee">
            {isDisconnected ? (
              <span className="text-ink-muted">{CONNECT_COPY.connectToSeeExactFees}</span>
            ) : (
              <NumberText value={0.4} minimumFractionDigits={2} unit="USDC" />
            )}
          </TicketReviewRow>
        </dl>
      )}
      {state === "error" ? (
        <Banner tone="notice" title="Quote could not be loaded">
          Review is disabled until a fresh quote arrives.
        </Banner>
      ) : null}
      {state === "refusal" ? (
        <Banner
          tone="critical"
          title={TICKET_COPY.refusalHeading}
          action={<CopyButton value={FIXTURE_VERBATIM_ERROR_TEXT} label="Copy message" />}
        >
          {FIXTURE_VERBATIM_ERROR_TEXT}
        </Banner>
      ) : null}
      {state === "rate-limited" ? (
        <p className="text-caption text-ink">
          {RATE_LIMIT_COPY.quotesSlowed(FIXTURE_RETRY_SECONDS)}
        </p>
      ) : null}
      {isDisconnected ? (
        <Button leadingIcon={Wallet} className="w-full">
          {CONNECT_COPY.connectWalletToTrade}
        </Button>
      ) : (
        <Button className="w-full" disabled>
          Review long order
        </Button>
      )}
      <RiskLine />
    </div>
  );
}

/* Positions, orders, history ----------------------------------------------------------------------- */

const POSITION_COLUMNS: readonly PreviewColumn[] = [
  { header: "Market" },
  { header: "Side" },
  { header: "Size", isNumeric: true },
  { header: "Entry", isNumeric: true },
  { header: "Mark", isNumeric: true },
  { header: "Liquidation", isNumeric: true },
  { header: "To liq.", isNumeric: true },
  { header: "Unrealised PnL", isNumeric: true },
  { header: "If closed now", isNumeric: true },
  { header: "Actions" },
];

function positionRows() {
  return FIXTURE_POSITION_ROWS.map((position) => [
    <span key="market" className="font-medium">
      {position.symbol}
    </span>,
    position.side,
    <NumberText key="size" value={position.sizeUsdc} unit="USDC" />,
    <PriceText
      key="entry"
      value={position.entryPrice}
      fractionDigits={position.priceFractionDigits}
    />,
    <PriceText
      key="mark"
      value={position.markPrice}
      fractionDigits={position.priceFractionDigits}
    />,
    <PriceText
      key="liquidation"
      value={position.liquidationPrice}
      fractionDigits={position.priceFractionDigits}
    />,
    <PercentText key="distance" value={position.distanceToLiquidationPercent} isSigned />,
    <SignedNumberText key="pnl" value={position.unrealisedPnlUsdc} />,
    <SignedNumberText key="close-now" value={position.ifClosedNowUsdc} />,
    <Button
      key="close"
      size="compact"
      variant="secondary"
      aria-label={`Close ${position.symbol} ${position.side.toLowerCase()}`}
    >
      Close
    </Button>,
  ]);
}

export function PositionsPreview({
  state,
}: {
  readonly state: "loading" | "error" | "rate-limited";
}) {
  switch (state) {
    case "loading":
      return (
        <PreviewTable
          caption="Open positions, loading"
          columns={POSITION_COLUMNS}
          skeletonRowCount={3}
          hasStickyActionColumn
        />
      );
    case "error":
      return (
        <div className="flex flex-col gap-2">
          <Banner
            tone="notice"
            title={ERROR_STATE_COPY.positions}
            action={
              <Button variant="secondary" size="compact" onClick={noOperation}>
                {ERROR_STATE_COPY.retry}
              </Button>
            }
          >
            {ERROR_STATE_COPY.lastKnownValues} <AsOfText value={FIXTURE_AS_OF_MS} />
          </Banner>
          <PreviewTable
            caption="Open positions, last known values"
            columns={POSITION_COLUMNS}
            rows={positionRows()}
            isDimmed
            hasStickyActionColumn
          />
        </div>
      );
    case "rate-limited":
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption text-ink-muted">{RATE_LIMIT_COPY.refreshSlowed}</p>
            <RateLimitedChip />
          </div>
          <PreviewTable
            caption="Open positions, refresh slowed"
            columns={POSITION_COLUMNS}
            rows={positionRows()}
            hasStickyActionColumn
          />
        </div>
      );
  }
}

const ORDER_COLUMNS: readonly PreviewColumn[] = [
  { header: "Market" },
  { header: "Type" },
  { header: "Side" },
  { header: "Price", isNumeric: true },
  { header: "Size", isNumeric: true },
  { header: "Status" },
  { header: "Actions" },
];

function orderRows() {
  return FIXTURE_ORDER_ROWS.map((order) => [
    <span key="market" className="font-medium">
      {order.symbol}
    </span>,
    order.orderType,
    order.side,
    <PriceText key="price" value={order.price} fractionDigits={order.priceFractionDigits} />,
    <NumberText key="size" value={order.sizeUsdc} unit="USDC" />,
    order.status,
    <Button
      key="cancel"
      size="compact"
      variant="secondary"
      aria-label={`Cancel ${order.symbol} order`}
    >
      Cancel
    </Button>,
  ]);
}

export function OrdersPreview({
  state,
}: {
  readonly state: "loading" | "empty" | "error" | "rate-limited";
}) {
  switch (state) {
    case "loading":
      return (
        <PreviewTable
          caption="Open orders, loading"
          columns={ORDER_COLUMNS}
          skeletonRowCount={3}
          hasStickyActionColumn
        />
      );
    case "empty":
      return (
        <div className="grid gap-2 md:grid-cols-2">
          <div className="rounded-card border border-hairline bg-surface">
            <EmptyState icon={ArrowLeftRight} headingLevel={4} title={EMPTY_STATE_COPY.orders} />
          </div>
          <div className="rounded-card border border-hairline bg-surface">
            <EmptyState icon={ArrowLeftRight} headingLevel={4} title={EMPTY_STATE_COPY.history} />
          </div>
        </div>
      );
    case "error":
      return (
        <div className="rounded-card border border-hairline bg-surface">
          <ErrorState headingLevel={4} title={ERROR_STATE_COPY.orders} onRetry={noOperation} />
        </div>
      );
    case "rate-limited":
      return (
        <div className="flex flex-col gap-2">
          <div className="flex justify-end">
            <RateLimitedChip />
          </div>
          <PreviewTable
            caption="Open orders, refresh slowed"
            columns={ORDER_COLUMNS}
            rows={orderRows()}
            hasStickyActionColumn
          />
        </div>
      );
  }
}

/* Deposit and withdraw ----------------------------------------------------------------------------- */

export function FundingPreview({
  state,
}: {
  readonly state: "loading" | "error" | "rate-limited";
}) {
  return (
    <div className="flex w-full max-w-ticket flex-col gap-3 rounded-card border border-hairline bg-surface p-4">
      <h4 className="text-heading">Deposit</h4>
      {state === "error" ? (
        <Banner
          tone="critical"
          title="The deposit could not be built"
          action={<CopyButton value={FIXTURE_VERBATIM_ERROR_TEXT} label="Copy message" />}
        >
          {FIXTURE_VERBATIM_ERROR_TEXT}
        </Banner>
      ) : null}
      {state === "rate-limited" ? (
        <p className="text-caption text-ink">{RATE_LIMIT_COPY.tryAgainIn(FIXTURE_RETRY_SECONDS)}</p>
      ) : null}
      <Button
        className="w-full"
        isLoading={state === "loading"}
        loadingLabel="Preparing deposit"
        disabled={state !== "loading"}
      >
        Deposit USDC
      </Button>
    </div>
  );
}

/* Rewards ------------------------------------------------------------------------------------------ */

function MeterFrame({
  owner,
  title,
  children,
}: {
  readonly owner: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-hairline bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-heading">{title}</h4>
        <span className="text-caption text-ink-muted">{owner}</span>
      </div>
      {children}
    </div>
  );
}

export function RewardsPreview({
  state,
}: {
  readonly state: "loading" | "empty" | "disconnected" | "error" | "rate-limited";
}) {
  const shellMeter = (
    <MeterFrame owner="Snibbu's" title="Shell Points">
      <Chip>{REWARDS_COPY.previewLabel}</Chip>
      <p className="text-caption text-ink-muted">{REWARDS_COPY.stakingPreview}</p>
    </MeterFrame>
  );
  let imperialMeterBody: ReactNode;
  switch (state) {
    case "loading":
      imperialMeterBody = (
        <SkeletonGroup label="Imperial Points" className="flex flex-col gap-2">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-2 w-full" />
        </SkeletonGroup>
      );
      break;
    case "empty":
      imperialMeterBody = <p className="text-body text-ink-muted">{EMPTY_STATE_COPY.rewards}</p>;
      break;
    case "disconnected":
      imperialMeterBody = (
        <div className="flex flex-col items-start gap-2">
          <p className="text-body text-ink-muted">{CONNECT_COPY.rewardsPrompt}</p>
          <Button leadingIcon={Wallet} size="compact">
            {CONNECT_COPY.connectWallet}
          </Button>
        </div>
      );
      break;
    case "error":
      imperialMeterBody = <p className="text-body text-ink">{ERROR_STATE_COPY.points}</p>;
      break;
    case "rate-limited":
      imperialMeterBody = (
        <div className="flex flex-col gap-1">
          <NumberText value={1240} unit="points" className="text-heading" />
          <AsOfText value={FIXTURE_AS_OF_MS} />
        </div>
      );
      break;
  }
  return (
    <div className="grid gap-2 md:grid-cols-2">
      <MeterFrame owner="Imperial's" title="Imperial Points">
        <Gift aria-hidden="true" className="size-4 text-ink-muted" strokeWidth={1.5} />
        {imperialMeterBody}
      </MeterFrame>
      {shellMeter}
    </div>
  );
}

/* Transparency ------------------------------------------------------------------------------------- */

const TRANSPARENCY_COLUMNS: readonly PreviewColumn[] = [
  { header: "Item" },
  { header: "Source" },
  { header: "Updated" },
];

export function TransparencyPreview({
  state,
}: {
  readonly state: "loading" | "error" | "rate-limited";
}) {
  if (state === "loading") {
    return (
      <PreviewTable
        caption="Transparency sources, loading"
        columns={TRANSPARENCY_COLUMNS}
        skeletonRowCount={3}
      />
    );
  }
  const table = (
    <PreviewTable
      caption={
        state === "rate-limited"
          ? "Transparency sources, refresh slowed"
          : "Transparency sources, one source failing"
      }
      columns={TRANSPARENCY_COLUMNS}
      rows={FIXTURE_TRANSPARENCY_ROWS.map((row) => [
        row.item,
        row.source,
        // In the error state one source fails and the others still render (passdown 2.6).
        row.isSourceAvailable || state === "rate-limited" ? (
          <AsOfText key="updated" value={FIXTURE_AS_OF_MS} />
        ) : (
          <span key="unavailable" className="font-medium text-ink">
            {ERROR_STATE_COPY.source}
          </span>
        ),
      ])}
    />
  );
  if (state === "rate-limited") {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex justify-end">
          <RateLimitedChip />
        </div>
        {table}
      </div>
    );
  }
  return table;
}
