"use client";

// File: apps/web/src/dev/gallery/state-matrix-section.tsx
// Purpose: DEVELOPMENT ONLY. Renders the passdown 2.6 state matrix: for every area, its Loading, Empty,
// Disconnected, Error and Rate-limited state, with "not applicable" cells explained, followed by the six
// additional status banners. Each cell carries a data attribute so the accessibility audit can count them.

import { CircleSlash, LineChart, RotateCw, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { DisclaimerLine } from "@/components/ui/compliance-lines";
import { SignInStep } from "@/components/auth/sign-in-step";
import {
  FIXTURE_PRICE_DELAY_SECONDS,
  FIXTURE_SIGN_IN_MESSAGE,
  FIXTURE_WALLET_ADDRESS,
  FIXTURE_RETRY_SECONDS,
  FIXTURE_VERBATIM_ERROR_TEXT,
} from "@/dev/fixtures/gallery-fixtures";
import {
  CONNECT_COPY,
  EMPTY_STATE_COPY,
  ERROR_STATE_COPY,
  SESSION_COPY,
  STATUS_BANNER_COPY,
} from "@/lib/interface-copy";
import {
  BoardTablePreview,
  ChartEmptyPreview,
  ChartFramePreview,
  ChopScaleLoadingPreview,
  ConnectPrompt,
  FundingPreview,
  OrdersPreview,
  PositionsPreview,
  RewardsPreview,
  TicketPreview,
  TransparencyPreview,
} from "./area-previews";
import { GallerySection } from "./gallery-section";

/** The five state columns of the passdown 2.6 matrix. */
export const STATE_COLUMNS = ["loading", "empty", "disconnected", "error", "rate-limited"] as const;

export type StateColumn = (typeof STATE_COLUMNS)[number];

const STATE_COLUMN_LABELS: Readonly<Record<StateColumn, string>> = {
  loading: "Loading",
  empty: "Empty",
  disconnected: "Disconnected (no wallet or expired JWT)",
  error: "Error",
  "rate-limited": "Rate-limited (429)",
};

/** A matrix cell is either a rendered state or the passdown's "n/a" with the reason. */
type StateCell = { readonly render: () => ReactNode } | { readonly notApplicableReason: string };

interface StateArea {
  readonly areaId: string;
  readonly title: string;
  readonly task: string;
  readonly cells: Readonly<Record<StateColumn, StateCell>>;
}

function noOperation(): void {
  return undefined;
}

function SessionExpiredDemo() {
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-body text-ink-muted">
        JWT expired: the re-sign sheet opens over the page and the ticket draft is kept.
      </p>
      <Button
        variant="secondary"
        onClick={() => {
          setIsSheetOpen(true);
        }}
      >
        Open session expired sheet
      </Button>
      <BottomSheet
        isOpen={isSheetOpen}
        onOpenChange={setIsSheetOpen}
        title={SESSION_COPY.expiredTitle}
        description={SESSION_COPY.expiredBody}
        footer={
          <Button
            onClick={() => {
              setIsSheetOpen(false);
            }}
          >
            {SESSION_COPY.signAgain}
          </Button>
        }
      >
        <SignInStep
          walletName="Phantom"
          address={FIXTURE_WALLET_ADDRESS}
          messageText={FIXTURE_SIGN_IN_MESSAGE}
          phase="reviewing_message"
          error={null}
        />
      </BottomSheet>
    </div>
  );
}

const STATE_AREAS: readonly StateArea[] = [
  {
    areaId: "board-table",
    title: "Board table",
    task: "T9",
    cells: {
      loading: { render: () => <BoardTablePreview state="loading" /> },
      empty: {
        render: () => (
          <EmptyState
            icon={LineChart}
            headingLevel={4}
            title={EMPTY_STATE_COPY.boardMarkets}
            primaryAction={
              <Button variant="secondary" leadingIcon={RotateCw} onClick={noOperation}>
                {ERROR_STATE_COPY.retry}
              </Button>
            }
          />
        ),
      },
      disconnected: { notApplicableReason: "Public data: the board works without a wallet." },
      error: { render: () => <BoardTablePreview state="error" /> },
      "rate-limited": { render: () => <BoardTablePreview state="rate-limited" /> },
    },
  },
  {
    areaId: "chop-scale",
    title: "CHOP scale and scores",
    task: "T9",
    cells: {
      loading: { render: () => <ChopScaleLoadingPreview /> },
      empty: {
        render: () => (
          <div className="flex flex-col gap-2">
            <EmptyState
              icon={LineChart}
              headingLevel={4}
              title={EMPTY_STATE_COPY.chopCalculating}
            />
            <DisclaimerLine />
          </div>
        ),
      },
      disconnected: { notApplicableReason: "Public data: no wallet needed." },
      error: {
        render: () => (
          <ErrorState
            headingLevel={4}
            title={ERROR_STATE_COPY.chopData}
            description={ERROR_STATE_COPY.chopDataDetail}
            onRetry={noOperation}
          />
        ),
      },
      "rate-limited": {
        notApplicableReason: "Served by our own API, which does not rate-limit the board.",
      },
    },
  },
  {
    areaId: "chart",
    title: "Chart",
    task: "T10",
    cells: {
      loading: { render: () => <ChartFramePreview state="loading" /> },
      empty: { render: () => <ChartEmptyPreview /> },
      disconnected: { notApplicableReason: "Public data: no wallet needed." },
      error: {
        render: () => (
          <div className="flex flex-col gap-2">
            <ErrorState headingLevel={4} title={ERROR_STATE_COPY.chartData} onRetry={noOperation} />
            <DisclaimerLine />
          </div>
        ),
      },
      "rate-limited": { render: () => <ChartFramePreview state="rate-limited" /> },
    },
  },
  {
    areaId: "ticket",
    title: "Order ticket",
    task: "T6",
    cells: {
      loading: { render: () => <TicketPreview state="loading" /> },
      empty: { notApplicableReason: "The ticket always shows a draft." },
      disconnected: { render: () => <TicketPreview state="disconnected" /> },
      error: {
        render: () => (
          <div className="flex flex-col gap-3 md:flex-row">
            <TicketPreview state="error" />
            <TicketPreview state="refusal" />
          </div>
        ),
      },
      "rate-limited": { render: () => <TicketPreview state="rate-limited" /> },
    },
  },
  {
    areaId: "positions",
    title: "Positions",
    task: "T7",
    cells: {
      loading: { render: () => <PositionsPreview state="loading" /> },
      empty: {
        render: () => (
          <EmptyState
            icon={Wallet}
            headingLevel={4}
            title={EMPTY_STATE_COPY.positions}
            primaryAction={<Button variant="secondary">{CONNECT_COPY.tradeAMarket}</Button>}
          />
        ),
      },
      disconnected: { render: () => <ConnectPrompt title={CONNECT_COPY.positionsPrompt} /> },
      error: { render: () => <PositionsPreview state="error" /> },
      "rate-limited": { render: () => <PositionsPreview state="rate-limited" /> },
    },
  },
  {
    areaId: "orders-history",
    title: "Orders and History",
    task: "T7",
    cells: {
      loading: { render: () => <OrdersPreview state="loading" /> },
      empty: { render: () => <OrdersPreview state="empty" /> },
      disconnected: { render: () => <ConnectPrompt title={CONNECT_COPY.ordersPrompt} /> },
      error: { render: () => <OrdersPreview state="error" /> },
      "rate-limited": { render: () => <OrdersPreview state="rate-limited" /> },
    },
  },
  {
    areaId: "funding",
    title: "Deposit and withdraw",
    task: "T5",
    cells: {
      loading: { render: () => <FundingPreview state="loading" /> },
      empty: { notApplicableReason: "A form, never empty." },
      disconnected: { render: () => <ConnectPrompt title={CONNECT_COPY.fundingPrompt} /> },
      error: { render: () => <FundingPreview state="error" /> },
      "rate-limited": { render: () => <FundingPreview state="rate-limited" /> },
    },
  },
  {
    areaId: "rewards",
    title: "Rewards",
    task: "R-track",
    cells: {
      loading: { render: () => <RewardsPreview state="loading" /> },
      empty: { render: () => <RewardsPreview state="empty" /> },
      disconnected: { render: () => <RewardsPreview state="disconnected" /> },
      error: { render: () => <RewardsPreview state="error" /> },
      "rate-limited": { render: () => <RewardsPreview state="rate-limited" /> },
    },
  },
  {
    areaId: "transparency",
    title: "Transparency",
    task: "U-track",
    cells: {
      loading: { render: () => <TransparencyPreview state="loading" /> },
      empty: { notApplicableReason: "Sources are a fixed list." },
      disconnected: { notApplicableReason: "Public page: no wallet needed." },
      error: { render: () => <TransparencyPreview state="error" /> },
      "rate-limited": { render: () => <TransparencyPreview state="rate-limited" /> },
    },
  },
  {
    areaId: "session",
    title: "Session",
    task: "T4",
    cells: {
      loading: { notApplicableReason: "Sign-in progress lives in the connect flow (T4)." },
      empty: { notApplicableReason: "No empty session state." },
      disconnected: { render: () => <SessionExpiredDemo /> },
      error: {
        render: () => (
          <Banner
            tone="critical"
            title={SESSION_COPY.signInFailedTitle}
            action={
              <Button variant="secondary" size="compact" onClick={noOperation}>
                {ERROR_STATE_COPY.retry}
              </Button>
            }
          >
            {FIXTURE_VERBATIM_ERROR_TEXT}
          </Banner>
        ),
      },
      "rate-limited": {
        render: () => (
          <Banner tone="notice" title={SESSION_COPY.signInThrottled(FIXTURE_RETRY_SECONDS)} />
        ),
      },
    },
  },
];

function NotApplicableCell({ reason }: { readonly reason: string }) {
  return (
    <p className="flex items-start gap-2 text-body text-ink-muted">
      <CircleSlash aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
      <span>Not applicable. {reason}</span>
    </p>
  );
}

function StatusBannersBlock() {
  return (
    <div
      className="flex flex-col gap-3 rounded-card border border-hairline bg-surface p-4"
      data-gallery-status-banners=""
    >
      <h3 className="text-heading">Additional status states</h3>
      <Banner tone="notice" title={STATUS_BANNER_COPY.marketClosedTitle}>
        {STATUS_BANNER_COPY.marketClosed}
      </Banner>
      <Banner tone="notice" title={STATUS_BANNER_COPY.haltedTitle}>
        {STATUS_BANNER_COPY.halted}
      </Banner>
      <Banner tone="info" title={STATUS_BANNER_COPY.backupLiquidityTitle}>
        {STATUS_BANNER_COPY.backupLiquidity}
      </Banner>
      <Banner tone="info" title={STATUS_BANNER_COPY.maintenanceTitle}>
        {STATUS_BANNER_COPY.maintenance}
      </Banner>
      <div className="flex flex-col gap-2">
        <Banner tone="notice" title={STATUS_BANNER_COPY.stalePriceTitle}>
          {STATUS_BANNER_COPY.stalePrice(FIXTURE_PRICE_DELAY_SECONDS)}
        </Banner>
        {/* Stale price is the one state that blocks submit (passdown 2.6). */}
        <Button disabled className="self-start">
          Review long order
        </Button>
      </div>
      <Banner tone="critical" title={STATUS_BANNER_COPY.imperialUnreachableTitle}>
        {STATUS_BANNER_COPY.imperialUnreachable}
      </Banner>
    </div>
  );
}

export function StateMatrixSection() {
  return (
    <GallerySection
      anchorId="states"
      title="State matrix (passdown 2.6)"
      description="Every area in each of the five states, rendered from fixtures. Previews stand in for components that arrive in later tasks; the copy and primitives are the production ones."
    >
      {STATE_AREAS.map((area) => (
        <section
          key={area.areaId}
          aria-labelledby={`state-area-${area.areaId}`}
          className="flex flex-col gap-3 rounded-card border border-hairline bg-surface p-4"
        >
          <h3 id={`state-area-${area.areaId}`} className="text-heading">
            {area.title}{" "}
            <span className="text-caption font-normal text-ink-muted">({area.task})</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 2xl:grid-cols-2">
            {STATE_COLUMNS.map((stateColumn) => {
              const cell = area.cells[stateColumn];
              return (
                <div
                  key={stateColumn}
                  data-gallery-state={`${area.areaId}:${stateColumn}`}
                  className="flex min-w-0 flex-col gap-2 rounded-card border border-hairline bg-canvas p-3"
                >
                  <p className="text-caption font-medium text-ink-muted">
                    {STATE_COLUMN_LABELS[stateColumn]}
                  </p>
                  {"render" in cell ? (
                    cell.render()
                  ) : (
                    <NotApplicableCell reason={cell.notApplicableReason} />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <StatusBannersBlock />
    </GallerySection>
  );
}
