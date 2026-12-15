"use client";

// File: apps/web/src/components/trade/order-ticket/order-ticket.tsx
// Purpose: OrderTicket (T6, passdown 2.4 b and 2.5) as two parts that render one controller (use-order-ticket.ts):
// OrderTicketBody (order type, direction, collateral, leverage, slippage, the always-visible review block with both
// fees, liquidation and the quote countdown, and the Review, Checking and Result views) and OrderTicketFooter (the
// reason Review is blocked, Imperial's preflight verdict, the primary action and the risk line). On desktop both
// parts stack in the ticket column; on phones the footer becomes the bottom sheet's sticky footer and repeats the
// liquidation price and both named fees, so they are on screen when the thumb reaches the button (spec v1 part 5).
//
// Degen ticket: direction is two coloured buttons (SideToggle), leverage opens at the market maximum with three tier
// buttons, OutcomeBlock shows the doubling and liquidation prices while the trader edits, and a One tap switch turns
// the primary action into a single press that sends a market open once Imperial's preflight passes.

import { Wallet } from "lucide-react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { ExecutionLine, RiskLine } from "@/components/ui/compliance-lines";
import { NumberInput } from "@/components/ui/number-input";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { CONNECT_COPY, STATUS_BANNER_COPY, TICKET_COPY } from "@/lib/interface-copy";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import {
  formatLeverage,
  numberToDecimalText,
  parsePositiveDecimal,
  positionSizeUsd,
} from "@/lib/trading/order-ticket-math";
import type { TicketOrderType } from "@/lib/trading/order-ticket-state";
import { formatBps, formatTicketPrice, formatUsd } from "@/lib/trading/ticket-format";
import type { OrderInstruction } from "@/lib/trading/trading-api";
import { CollateralField } from "./collateral-field";
import { FeeBlock, type FeeBlockStatus } from "./fee-block";
import { LeverageControl } from "./leverage-control";
import { LiquidationBlock } from "./liquidation-block";
import { OrderCheckPanel, OrderResultPanel } from "./order-outcome-panels";
import { OutcomeBlock } from "./outcome-block";
import { PositionSummary } from "./position-summary";
import { QuoteTimer } from "./quote-timer";
import { RefusalCallout } from "./refusal-callout";
import { ReviewRow } from "./review-row";
import { SideToggle } from "./side-toggle";
import type { OrderTicketController, ReviewBlock } from "./use-order-ticket";

export type OrderTicketLayout = "column" | "sheet";

interface OrderTicketPartProps {
  readonly controller: OrderTicketController;
  readonly layout: OrderTicketLayout;
}

function isOpenOrderType(orderType: TicketOrderType): orderType is "market" | "limit" {
  return orderType === "market" || orderType === "limit";
}

function sideText(side: "long" | "short" | "unknown"): string {
  return side === "short" ? ORDER_TICKET_COPY.sideShort : ORDER_TICKET_COPY.sideLong;
}

/** What the fee and liquidation blocks can show for the current quote. */
function quoteDisplayStatus(controller: OrderTicketController): FeeBlockStatus {
  const { quote, isSignedIn } = controller;
  if (!isSignedIn || quote.status === "signed_out") {
    return "signed_out";
  }
  if (quote.current !== null) {
    return "ready";
  }
  return quote.status === "loading" ? "loading" : "unavailable";
}

function reviewBlockText(block: ReviewBlock): string {
  switch (block.kind) {
    case "stale_prices":
      return block.ageText === null
        ? ORDER_TICKET_COPY.reviewBlockedStale
        : `${STATUS_BANNER_COPY.stalePriceTitle} by ${block.ageText}. ${ORDER_TICKET_COPY.reviewBlockedStale}`;
    case "halted":
      return ORDER_TICKET_COPY.reviewBlockedHalted;
    case "no_price":
      return ORDER_TICKET_COPY.reviewBlockedNoPrice;
    case "market_data_unavailable":
      return ORDER_TICKET_COPY.reviewBlockedMarketData;
    case "cross_margin":
      return ORDER_TICKET_COPY.crossMarginBody;
  }
}

/** A short line naming the order under review, shown in place of the collapsed inputs. */
function reviewSummaryText(
  controller: OrderTicketController,
  instruction: OrderInstruction,
): string {
  const priceDecimals = controller.market.data?.market.priceDecimals ?? 2;
  switch (instruction.kind) {
    case "open_market":
    case "open_limit":
      return ORDER_TICKET_COPY.reviewSummaryOpen(
        sideText(instruction.side),
        instruction.kind === "open_limit"
          ? ORDER_TICKET_COPY.orderTypeLimit
          : ORDER_TICKET_COPY.orderTypeMarket,
        formatUsd(Number(instruction.collateralUsd)),
        formatLeverage(instruction.leverage),
      );
    case "take_profit":
    case "stop_loss":
      return ORDER_TICKET_COPY.reviewSummaryTrigger(
        instruction.kind === "take_profit"
          ? ORDER_TICKET_COPY.takeProfitName
          : ORDER_TICKET_COPY.stopLossName,
        formatTicketPrice(Number(instruction.triggerPrice), priceDecimals),
      );
    case "close_market": {
      const position = controller.positions.find(
        (candidate) => candidate.id === instruction.positionId,
      );
      return ORDER_TICKET_COPY.reviewSummaryClose(
        sideText(position?.side ?? "long"),
        position?.sizeUsd === null || position === undefined ? "-" : formatUsd(position.sizeUsd),
      );
    }
  }
}

/* Body ------------------------------------------------------------------------------------------------------- */

export function OrderTicketBody({ controller, layout }: OrderTicketPartProps) {
  const { state, market, isSignedIn, selectedPosition, positions, symbol } = controller;
  const { phase } = state;
  const marketView = market.data?.market ?? null;
  const priceDecimals = marketView?.priceDecimals ?? 2;

  if (phase.name === "checking") {
    return (
      <OrderCheckPanel
        phase={phase}
        onCheckAgain={controller.checkAgain}
        onDismiss={controller.dismissResult}
      />
    );
  }
  if (phase.name === "result") {
    return (
      <OrderResultPanel
        phase={phase}
        priceDecimals={priceDecimals}
        onDismiss={controller.dismissResult}
      />
    );
  }

  const isReview = phase.name === "review";
  const isLocked = phase.name === "submitting" || controller.isConfirming;
  const marginMode = controller.account.data?.profile.marginMode ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        {layout === "column" ? (
          <h2 className="text-heading text-ink">{ORDER_TICKET_COPY.heading}</h2>
        ) : (
          <span />
        )}
        {phase.name === "draft" ? (
          <Switch
            label={ORDER_TICKET_COPY.oneTapLabel}
            isChecked={controller.isOneTapEnabled}
            disabled={isLocked}
            onCheckedChange={controller.setOneTapEnabled}
          />
        ) : null}
      </div>

      {isSignedIn ? (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-body">
            <span className="text-ink-muted">
              {ORDER_TICKET_COPY.profileLabel(controller.profileIndex)}
            </span>
            <span title={ORDER_TICKET_COPY.marginModeHelp}>
              <span className="text-ink-muted">{ORDER_TICKET_COPY.marginLabel} </span>
              {marginMode === "cross"
                ? ORDER_TICKET_COPY.marginCross
                : marginMode === "isolated"
                  ? ORDER_TICKET_COPY.marginIsolated
                  : ORDER_TICKET_COPY.marginUnknown}
            </span>
          </div>
          {marginMode === "cross" ? (
            <p className="text-caption text-ink-muted">
              {ORDER_TICKET_COPY.crossMarginExplanation}
            </p>
          ) : null}
        </div>
      ) : null}

      {isSignedIn && selectedPosition !== null && phase.name === "draft" ? (
        <PositionSummary
          symbol={symbol}
          positions={positions}
          selectedPosition={selectedPosition}
          priceDecimals={priceDecimals}
          disabled={isLocked || marketView?.markPrice === null}
          onSelectPosition={(positionId) => {
            controller.edit({ selectedPositionId: positionId });
          }}
          onClose={controller.openCloseReview}
        />
      ) : null}

      {isReview || phase.name === "submitting" ? (
        <div className="flex items-start justify-between gap-2 rounded-card border border-hairline bg-canvas p-3">
          <p className="text-body font-medium text-ink">
            {reviewSummaryText(controller, phase.instruction)}
          </p>
          {isReview ? (
            <Button
              variant="ghost"
              size="compact"
              disabled={isLocked}
              onClick={controller.backToDraft}
            >
              {ORDER_TICKET_COPY.editOrder}
            </Button>
          ) : null}
        </div>
      ) : (
        <TicketInputs controller={controller} />
      )}

      <ReviewBlock controller={controller} />
    </div>
  );
}

function TicketInputs({ controller }: { readonly controller: OrderTicketController }) {
  const { state, market, selectedPosition, draftCheck, isSignedIn, symbol } = controller;
  const { draft } = state;
  const marketView = market.data?.market ?? null;
  const priceDecimals = marketView?.priceDecimals ?? 2;
  const markPrice = marketView?.markPrice ?? null;
  const isOpen = isOpenOrderType(draft.orderType);
  const hasPosition = selectedPosition !== null;
  const disabled = marketView === null;
  const limitPriceError = draftCheck?.limitPriceError ?? null;
  const marketError = draftCheck?.marketError ?? null;

  const markHelper =
    markPrice === null ? null : (
      <Button
        variant="ghost"
        size="compact"
        aria-label={ORDER_TICKET_COPY.markPriceButtonAccessible(
          formatTicketPrice(markPrice, priceDecimals),
        )}
        onClick={() => {
          const markText = numberToDecimalText(markPrice, priceDecimals);
          controller.edit(
            draft.orderType === "limit"
              ? { limitPriceText: markText }
              : { triggerPriceText: markText },
          );
        }}
      >
        {ORDER_TICKET_COPY.markPriceButton(formatTicketPrice(markPrice, priceDecimals))}
      </Button>
    );

  return (
    <fieldset className="flex min-w-0 flex-col gap-4" disabled={disabled}>
      <legend className="sr-only">{ORDER_TICKET_COPY.heading}</legend>
      <div className="flex flex-col gap-1">
        <Segmented<TicketOrderType>
          label={ORDER_TICKET_COPY.orderTypeLabel}
          isFullWidth
          value={draft.orderType}
          options={[
            { value: "market", label: ORDER_TICKET_COPY.orderTypeMarket },
            { value: "limit", label: ORDER_TICKET_COPY.orderTypeLimit },
            {
              value: "take_profit",
              label: ORDER_TICKET_COPY.orderTypeTakeProfit,
              disabled: !hasPosition,
            },
            {
              value: "stop_loss",
              label: ORDER_TICKET_COPY.orderTypeStopLoss,
              disabled: !hasPosition,
            },
          ]}
          onValueChange={(orderType) => {
            controller.edit({ orderType });
          }}
        />
        {!hasPosition ? (
          <p className="text-caption text-ink-muted">
            {ORDER_TICKET_COPY.triggerNeedsPosition(symbol)}
          </p>
        ) : null}
      </div>

      {isOpen ? (
        <>
          <SideToggle
            side={draft.side}
            disabled={disabled}
            onSideChange={(side) => {
              controller.edit({ side });
            }}
          />
          {draft.orderType === "limit" ? (
            <div className="flex flex-col gap-1">
              <NumberInput
                label={ORDER_TICKET_COPY.limitPriceLabel}
                value={draft.limitPriceText}
                maximumFractionDigits={Math.min(12, priceDecimals)}
                {...(limitPriceError === null ? {} : { errorText: limitPriceError })}
                onValueChange={(limitPriceText) => {
                  controller.edit({ limitPriceText });
                }}
              />
              {markHelper !== null ? <div className="self-end">{markHelper}</div> : null}
            </div>
          ) : null}
          <CollateralField
            collateralText={draft.collateralText}
            availableUsd={isSignedIn ? controller.availableUsd : null}
            isAvailableUnknown={isSignedIn && controller.balances.status === "failed"}
            errorText={draftCheck?.collateralError ?? null}
            disabled={disabled}
            onCollateralChange={(collateralText) => {
              controller.edit({ collateralText });
            }}
          />
          <LeverageControl
            leverage={draft.leverage}
            maximumLeverage={controller.maximumLeverage}
            leverageCap={controller.leverageCap}
            proceedAboveCap={draft.proceedAboveCap}
            errorText={draftCheck?.leverageError ?? null}
            disabled={disabled}
            onLeverageChange={(leverage) => {
              controller.edit({ leverage });
            }}
            onProceedAboveCapChange={(proceedAboveCap) => {
              controller.edit({ proceedAboveCap });
            }}
          />
          <OutcomeBlock
            status={quoteDisplayStatus(controller)}
            side={draft.side}
            leverage={draft.leverage}
            collateralUsd={parsePositiveDecimal(draft.collateralText)}
            referenceEntryPrice={
              controller.quote.current?.preview.quote.estimatedEntryPrice ?? markPrice
            }
            liquidation={controller.quote.current?.preview.liquidation ?? null}
            priceDecimals={priceDecimals}
          />
        </>
      ) : (
        <div className="flex flex-col gap-1">
          <NumberInput
            label={ORDER_TICKET_COPY.triggerPriceLabel}
            value={draft.triggerPriceText}
            maximumFractionDigits={Math.min(12, priceDecimals)}
            helperText={
              draft.orderType === "take_profit"
                ? ORDER_TICKET_COPY.takeProfitHelp
                : ORDER_TICKET_COPY.stopLossHelp
            }
            {...(controller.triggerError === null ? {} : { errorText: controller.triggerError })}
            onValueChange={(triggerPriceText) => {
              controller.edit({ triggerPriceText });
            }}
          />
          {markHelper !== null ? <div className="self-end">{markHelper}</div> : null}
        </div>
      )}

      {marketError !== null ? (
        <p className="text-caption font-medium text-ink">{marketError}</p>
      ) : null}
    </fieldset>
  );
}

/* Review block ----------------------------------------------------------------------------------------------- */

/** The always-visible summary: size, entry, liquidation, both fees and the quote timer (passdown 2.11). */
function ReviewBlock({ controller }: { readonly controller: OrderTicketController }) {
  const { state, market, quote, config, selectedPosition } = controller;
  const { draft, phase } = state;
  const marketView = market.data?.market ?? null;
  const priceDecimals = marketView?.priceDecimals ?? 2;
  const instruction =
    phase.name === "review" || phase.name === "submitting" ? phase.instruction : null;
  const isClose = instruction?.kind === "close_market";
  const isTrigger =
    !isClose && (draft.orderType === "take_profit" || draft.orderType === "stop_loss");

  if (isClose || isTrigger) {
    const position = isClose
      ? (controller.positions.find((candidate) => candidate.id === instruction.positionId) ?? null)
      : selectedPosition;
    const builderFee = config?.builderFee ?? null;
    const positionSizeUsd = position?.sizeUsd ?? null;
    const positionLiquidationPrice = position?.liquidationPrice ?? null;
    const markPrice = marketView?.markPrice ?? null;
    const triggerPrice = parsePositiveDecimal(draft.triggerPriceText);
    return (
      <section
        className="flex flex-col gap-2 border-t border-hairline pt-3"
        aria-label={ORDER_TICKET_COPY.reviewHeading}
      >
        <dl className="flex flex-col gap-1.5">
          <ReviewRow label={ORDER_TICKET_COPY.positionSize}>
            {positionSizeUsd === null ? "-" : `${formatUsd(positionSizeUsd)} USD`}
          </ReviewRow>
          {isClose ? (
            <ReviewRow label={ORDER_TICKET_COPY.exitEstimate}>
              {markPrice === null ? "-" : formatTicketPrice(markPrice, priceDecimals)}
            </ReviewRow>
          ) : (
            <ReviewRow label={ORDER_TICKET_COPY.triggerPriceLabel}>
              {triggerPrice === null ? "-" : formatTicketPrice(triggerPrice, priceDecimals)}
            </ReviewRow>
          )}
          <ReviewRow label={ORDER_TICKET_COPY.positionLiquidation}>
            {positionLiquidationPrice === null
              ? "-"
              : formatTicketPrice(positionLiquidationPrice, priceDecimals)}
          </ReviewRow>
          <ReviewRow label={ORDER_TICKET_COPY.imperialFee}>
            <span className="text-ink-muted">{ORDER_TICKET_COPY.feeChargedOnFill}</span>
          </ReviewRow>
          <ReviewRow
            label={ORDER_TICKET_COPY.builderFee}
            detail={
              builderFee?.status === "inactive"
                ? ORDER_TICKET_COPY.builderFeeInactiveNote(builderFee.reason)
                : undefined
            }
          >
            {builderFee?.status === "active" ? (
              ORDER_TICKET_COPY.feeRate(formatBps(builderFee.feeBps))
            ) : (
              <span className="text-ink-muted">{ORDER_TICKET_COPY.builderFeeInactive}</span>
            )}
          </ReviewRow>
        </dl>
        {isClose ? (
          <p className="text-caption text-ink-muted">
            {ORDER_TICKET_COPY.closePositionDescription}
          </p>
        ) : null}
      </section>
    );
  }

  const status = quoteDisplayStatus(controller);
  const preview = quote.current?.preview ?? null;
  const collateral = parsePositiveDecimal(draft.collateralText);
  const sizeUsd =
    preview?.notionalUsd ??
    (collateral === null ? null : positionSizeUsd(collateral, draft.leverage));
  const reviewed = phase.name === "review" && phase.pricesChanged ? phase.reviewedPrices : null;

  return (
    <section
      className="flex flex-col gap-2 border-t border-hairline pt-3"
      aria-label={ORDER_TICKET_COPY.reviewHeading}
    >
      <dl className="flex flex-col gap-1.5">
        <ReviewRow label={ORDER_TICKET_COPY.positionSize}>
          {sizeUsd === null ? "-" : `${formatUsd(sizeUsd)} USD`}
        </ReviewRow>
        {status === "signed_out" ? null : (
          <ReviewRow
            label={
              draft.orderType === "limit"
                ? ORDER_TICKET_COPY.limitEntry
                : ORDER_TICKET_COPY.entryEstimate
            }
            isChanged={reviewed !== null}
          >
            {preview === null ? (
              <span className="text-ink-muted">-</span>
            ) : (
              formatTicketPrice(preview.quote.estimatedEntryPrice, priceDecimals)
            )}
          </ReviewRow>
        )}
        <LiquidationBlock
          status={status}
          liquidation={preview?.liquidation ?? null}
          priceDecimals={priceDecimals}
          isChanged={reviewed !== null}
        />
        {preview !== null && draft.orderType === "market" ? (
          <ReviewRow label={ORDER_TICKET_COPY.priceImpact}>
            {formatBps(preview.quote.priceImpactBps)} bps
          </ReviewRow>
        ) : null}
        <FeeBlock
          status={status}
          fees={preview?.fees ?? null}
          builderFee={config?.builderFee ?? null}
        />
      </dl>
      {status === "signed_out" ? (
        <p className="text-caption text-ink-muted">{ORDER_TICKET_COPY.previewNeedsWallet}</p>
      ) : (
        <QuoteTimer
          quote={quote}
          monotonicNow={controller.monotonicNow}
          onRetry={controller.retryQuote}
        />
      )}
      {preview?.availability.checked === true && !preview.availability.available ? (
        <p className="text-caption font-medium text-ink">
          {ORDER_TICKET_COPY.openUnavailable}
          {preview.availability.reason !== null ? ` ${preview.availability.reason}` : ""}
        </p>
      ) : null}
    </section>
  );
}

/* Footer ----------------------------------------------------------------------------------------------------- */

export function OrderTicketFooter({ controller, layout }: OrderTicketPartProps) {
  const { state, reviewBlock, quote } = controller;
  const { draft, phase } = state;

  if (phase.name === "checking" || phase.name === "result") {
    return layout === "sheet" ? <RiskLine /> : null;
  }

  const isOpen =
    isOpenOrderType(draft.orderType) &&
    !(phase.name !== "draft" && phase.instruction.kind === "close_market");
  const marketView = controller.market.data?.market ?? null;
  const priceDecimals = marketView?.priceDecimals ?? 2;
  const preview = quote.current?.preview ?? null;
  const status = quoteDisplayStatus(controller);

  return (
    <div className="flex w-full flex-col gap-3">
      {layout === "sheet" && isOpen ? (
        <dl className="flex flex-col gap-1">
          <LiquidationBlock
            status={status}
            liquidation={preview?.liquidation ?? null}
            priceDecimals={priceDecimals}
            isCompact
          />
          <FeeBlock
            status={status}
            fees={preview?.fees ?? null}
            builderFee={controller.config?.builderFee ?? null}
            isCompact
          />
        </dl>
      ) : null}
      {layout === "sheet" && isOpen && status !== "signed_out" ? (
        <QuoteTimer
          quote={quote}
          monotonicNow={controller.monotonicNow}
          onRetry={controller.retryQuote}
        />
      ) : null}

      {reviewBlock !== null && phase.name === "draft" ? (
        <Banner
          tone={reviewBlock.kind === "halted" ? "critical" : "notice"}
          title={
            reviewBlock.kind === "halted"
              ? STATUS_BANNER_COPY.haltedTitle
              : reviewBlock.kind === "stale_prices"
                ? STATUS_BANNER_COPY.stalePriceTitle
                : reviewBlock.kind === "cross_margin"
                  ? ORDER_TICKET_COPY.crossMarginTitle
                  : ORDER_TICKET_COPY.quoteUnavailable
          }
        >
          {reviewBlockText(reviewBlock)}
        </Banner>
      ) : null}

      {phase.name === "review" ? <PreflightStatus controller={controller} /> : null}

      <PrimaryActions controller={controller} />

      {phase.name === "review" ? <ExecutionLine /> : null}
      <RiskLine />
    </div>
  );
}

function PreflightStatus({ controller }: { readonly controller: OrderTicketController }) {
  const { phase } = controller.state;
  if (phase.name !== "review") {
    return null;
  }
  const { preflight } = phase;
  return (
    <div className="flex flex-col gap-2">
      {phase.pricesChanged ? (
        <p className="text-caption font-medium text-ink" role="status">
          {ORDER_TICKET_COPY.pricesChangedNote}
        </p>
      ) : null}
      {preflight.status === "checking" ? (
        <p className="text-caption text-ink-muted" role="status">
          {ORDER_TICKET_COPY.preflightChecking}
        </p>
      ) : null}
      {preflight.status === "passed" ? (
        <p className="text-caption text-ink-muted" role="status">
          {ORDER_TICKET_COPY.preflightPassed}
        </p>
      ) : null}
      {preflight.status === "unavailable" ? (
        <p className="text-caption text-ink" role="status">
          {preflight.message}
        </p>
      ) : null}
      {preflight.status === "refused" ? <RefusalCallout refusal={preflight.refusal} /> : null}
    </div>
  );
}

function reviewButtonLabel(orderType: TicketOrderType, side: "long" | "short"): string {
  switch (orderType) {
    case "market":
      return ORDER_TICKET_COPY.reviewOrder(side);
    case "limit":
      return ORDER_TICKET_COPY.reviewLimitOrder(side);
    case "take_profit":
      return ORDER_TICKET_COPY.reviewTakeProfit;
    case "stop_loss":
      return ORDER_TICKET_COPY.reviewStopLoss;
  }
}

function confirmButtonLabel(instruction: OrderInstruction): string {
  switch (instruction.kind) {
    case "open_market":
      return ORDER_TICKET_COPY.confirmOrder(instruction.side);
    case "open_limit":
      return ORDER_TICKET_COPY.confirmLimitOrder(instruction.side);
    case "take_profit":
      return ORDER_TICKET_COPY.confirmTakeProfit;
    case "stop_loss":
      return ORDER_TICKET_COPY.confirmStopLoss;
    case "close_market":
      return ORDER_TICKET_COPY.confirmClose;
  }
}

function PrimaryActions({ controller }: { readonly controller: OrderTicketController }) {
  const { state, isSignedIn, quote, availableUsd } = controller;
  const { draft, phase } = state;

  if (!isSignedIn) {
    return (
      <Button leadingIcon={Wallet} className="w-full" size="default" onClick={controller.connect}>
        {CONNECT_COPY.connectWalletToTrade}
      </Button>
    );
  }

  if (phase.name === "submitting") {
    return (
      <Button className="w-full" isLoading loadingLabel={TICKET_COPY.sendingToImperial}>
        {confirmButtonLabel(phase.instruction)}
      </Button>
    );
  }

  if (phase.name === "review") {
    const isBlocked = phase.preflight.status === "refused" || phase.preflight.status === "checking";
    return (
      <div className="flex flex-col-reverse gap-2 md:flex-row">
        <Button
          variant="secondary"
          className="md:flex-1"
          disabled={controller.isConfirming}
          onClick={controller.backToDraft}
        >
          {ORDER_TICKET_COPY.back}
        </Button>
        <Button
          className="md:flex-[2]"
          disabled={isBlocked}
          isLoading={controller.isConfirming}
          loadingLabel={TICKET_COPY.sendingToImperial}
          onClick={controller.confirm}
        >
          {phase.pricesChanged
            ? ORDER_TICKET_COPY.pricesChanged
            : confirmButtonLabel(phase.instruction)}
        </Button>
      </div>
    );
  }

  if (phase.name !== "draft") {
    return null;
  }

  const isOpen = isOpenOrderType(draft.orderType);
  if (isOpen && availableUsd !== null && availableUsd <= 0) {
    return (
      <div className="flex flex-col gap-1">
        <Button className="w-full" disabled>
          {ORDER_TICKET_COPY.depositToTrade}
        </Button>
        <p className="text-caption text-ink-muted">{ORDER_TICKET_COPY.depositNote}</p>
      </div>
    );
  }

  const isWaitingForQuote =
    isOpen &&
    controller.draftCheck?.isValid === true &&
    quote.current === null &&
    quote.status === "loading";
  if (controller.isOneTapActive) {
    // One tap: the button names exactly what the press sends and takes the direction's colour.
    return (
      <div className="flex flex-col gap-1">
        <Button
          variant={draft.side === "long" ? "gain" : "loss"}
          className="w-full font-semibold"
          disabled={!controller.canReview}
          isLoading={isWaitingForQuote}
          loadingLabel={ORDER_TICKET_COPY.gettingQuote}
          onClick={controller.sendWithOneTap}
        >
          {ORDER_TICKET_COPY.oneTapSend(
            draft.side,
            controller.symbol,
            formatLeverage(draft.leverage),
          )}
        </Button>
        <p className="text-caption text-ink-muted">{ORDER_TICKET_COPY.oneTapOnNote}</p>
      </div>
    );
  }
  return (
    <Button
      className="w-full"
      disabled={!controller.canReview}
      isLoading={isWaitingForQuote}
      loadingLabel={ORDER_TICKET_COPY.gettingQuote}
      onClick={controller.openReview}
    >
      {reviewButtonLabel(draft.orderType, draft.side)}
    </Button>
  );
}
