// File: apps/web/src/lib/trading/order-ticket-copy.ts
// Purpose: every string the order ticket (T6) shows that is not already in lib/interface-copy.ts (which keeps the
// passdown's own microcopy: quote countdown, fill rule, refusal heading, sending and checking labels). Rules from
// passdown 2.1 and 2.8: sentence case, no em dashes, no buy or sell framing, no projected profit, no thrill naming of
// leverage. Strings marked [Proposed] are not in either spec and need owner review.
//
// The strings under "Degen ticket" follow the owner's degen direction (December 2026) and knowingly depart from two
// of those rules: the tier names are playful, and the doubling line states what a favourable move would pay. Both
// are marked [Degen] so a later copy review can find them.

import type { BuilderFeeInactiveReason } from "./trading-api";
import type { TicketSide, UnknownOutcomeReason } from "./order-ticket-state";

const SIDE_LABEL: Readonly<Record<TicketSide, string>> = { long: "long", short: "short" };

export const ORDER_TICKET_COPY = {
  heading: "Order ticket",
  orderTypeLabel: "Order type",
  orderTypeMarket: "Market",
  orderTypeLimit: "Limit",
  orderTypeTakeProfit: "TP",
  orderTypeStopLoss: "SL",
  sideLabel: "Direction",
  sideLong: "Long",
  sideShort: "Short",
  collateralLabel: "Collateral",
  collateralUnit: "USDC",
  // [Proposed] spec v1 shows "Available 2,412.08 USDC".
  available: (amountText: string): string => `Available ${amountText} USDC`,
  availableUnknown: "Available balance could not be read",
  shareLabel: (percent: number): string => (percent === 100 ? "Max" : `${String(percent)}%`),
  shareAccessibleLabel: (percent: number): string =>
    percent === 100 ? "Use all available USDC" : `Use ${String(percent)}% of available USDC`,
  leverageLabel: "Leverage",
  leverageSliderLabel: "Adjust leverage",
  leverageDecrease: "Decrease leverage by 1",
  leverageIncrease: "Increase leverage by 1",
  leveragePresetsLabel: "Leverage presets",
  leverageMaximumChip: "Max",
  yourCap: "Your cap",
  // Passdown 2.4 b: crossing the trader's cap shows an inline note and needs explicit consent.
  aboveCapNote: (capText: string): string =>
    `This is above your leverage cap of ${capText}. Liquidation comes closer as leverage rises.`,
  proceedAboveCap: "Proceed above my cap",
  // Spec v1 3.2 item 6, shown above 20x.
  liquidationMoveExact: (leverageText: string, percentText: string): string =>
    `At ${leverageText}, a ${percentText} move against you liquidates this position.`,
  liquidationMoveUpperBound: (leverageText: string, percentText: string): string =>
    `At ${leverageText}, a move of less than ${percentText} against you can liquidate this position.`,
  // Degen ticket ------------------------------------------------------------------------------------------------
  // [Degen] Leverage tiers, lowest first; the last is always the market's own maximum.
  leverageTiersLabel: "Leverage tiers",
  leverageTierName: { low: "Scuttle", middle: "Pinch", maximum: "Full claw" },
  leverageTierAccessible: (tierName: string, leverageText: string): string =>
    `${tierName}, ${leverageText}`,
  oneTapLabel: "One tap",
  oneTapOnNote:
    "One tap is on. A market order is sent on the first press once Imperial's pre-check passes, with no review step.",
  oneTapOffNote: "One tap is off. You review each order before it is sent.",
  // [Degen] The primary action while One tap is on, for example "Long SOL 100x now".
  oneTapSend: (side: TicketSide, symbol: string, leverageText: string): string =>
    `${side === "long" ? "Long" : "Short"} ${symbol} ${leverageText} now`,
  outcomeHeading: "What this order does",
  doublesLabel: "Doubles",
  // [Degen] Before fees and funding, which is said next to it.
  doublesDetail: (signedPercentText: string, amountText: string): string =>
    `a ${signedPercentText} move pays +${amountText} USDC before fees`,
  doublesAtZero: "a short at 1x doubles only if the price reaches zero",
  liquidationLabel: "Liquidation",
  liquidationDetail: (signedPercentText: string, amountText: string): string =>
    `a ${signedPercentText} move loses all ${amountText} USDC`,
  outcomeNeedsQuote: "Enter collateral to see these prices",
  outcomeNeedsWallet: "Connect a wallet to see Imperial's liquidation price",
  limitPriceLabel: "Limit price",
  triggerPriceLabel: "Trigger price",
  markPriceButton: (priceText: string): string => `Mark ${priceText}`,
  markPriceButtonAccessible: (priceText: string): string => `Use the mark price, ${priceText}`,
  marginLabel: "Margin",
  marginIsolated: "Isolated",
  marginCross: "Cross",
  marginUnknown: "Not reported",
  // Spec v1 3.2 item 1.
  crossMarginExplanation:
    "Cross margin shares collateral across your positions in this profile. A loss on one can bring the others closer to liquidation.",
  // [Proposed] margin mode is read from the profile; switching it is not part of the ticket yet.
  marginModeHelp: "Margin mode is set per profile on Imperial. This order uses the profile's mode.",
  profileLabel: (profileIndex: number): string => `Profile ${String(profileIndex)}`,
  slippageLabel: "Slippage limit",
  slippageEdit: "Edit",
  slippageDone: "Done",
  slippagePresetsLabel: "Slippage limit presets",
  slippageCustomLabel: "Custom slippage limit",
  slippageCustomError: "Enter a percent between 0.01 and 100.",
  // Review block.
  reviewHeading: "Review",
  positionSize: "Position size",
  entryEstimate: "Entry (est.)",
  limitEntry: "Entry (limit)",
  liquidationEstimate: "Liquidation (est.)",
  liquidationDistance: (percentText: string): string => `${percentText} from entry`,
  collateralAtRisk: (amountText: string): string => `you lose all ${amountText} USDC`,
  liquidationNotProjectable: "Imperial did not project a price for this order",
  liquidationPreviewFailed: "Liquidation price could not be loaded",
  priceImpact: "Price impact (est.)",
  imperialFee: "Imperial fee",
  builderFee: "The Chop fee",
  feeRate: (bpsText: string): string => `${bpsText} bp`,
  builderFeeInfoLabel: "About The Chop fee",
  builderFeeTooltip:
    "The Chop's builder fee. It is charged by Imperial on each fill, on open and on close, and paid to The Chop.",
  builderFeeInactive: "Not charged",
  builderFeeInactiveNote: (reason: BuilderFeeInactiveReason): string => {
    switch (reason) {
      case "not_configured":
      case "unknown_code":
      case "deactivated":
        return "The Chop's builder fee is not active, so orders carry Imperial's fee only.";
      case "verifying":
      case "unverified":
        return "The Chop's builder fee is not confirmed with Imperial yet, so orders carry Imperial's fee only.";
      case "rate_mismatch":
        return "The Chop's builder fee is paused while its rate is confirmed with Imperial, so orders carry Imperial's fee only.";
    }
  },
  totalFees: "Total fees",
  breakEven: "Move to cover fees",
  // [Proposed] explains that the break-even figure covers opening and closing.
  breakEvenHelp: "Fees for opening and closing this size, as a price move.",
  quoteUpdating: "Refreshing quote",
  quoteRefreshingAfterExpiry: "Quote expired, refreshing",
  quoteSignedOut: "Quotes need a signed-in wallet",
  quoteUnavailable: "Quote unavailable",
  quoteRetry: "Retry",
  // Availability from GET /armada/open-availability.
  openUnavailable: "Imperial reports this order cannot open right now.",
  // Buttons.
  reviewOrder: (side: TicketSide): string => `Review ${SIDE_LABEL[side]} order`,
  reviewLimitOrder: (side: TicketSide): string => `Review limit ${SIDE_LABEL[side]} order`,
  reviewTakeProfit: "Review take profit",
  reviewStopLoss: "Review stop loss",
  confirmOrder: (side: TicketSide): string => `Confirm ${SIDE_LABEL[side]} order`,
  confirmLimitOrder: (side: TicketSide): string => `Confirm limit ${SIDE_LABEL[side]} order`,
  confirmTakeProfit: "Confirm take profit",
  confirmStopLoss: "Confirm stop loss",
  confirmClose: "Confirm close",
  gettingQuote: "Getting quote",
  // Spec v1 3.2 quote freshness item 3.
  pricesChanged: "Prices changed. Review and submit again",
  pricesChangedNote: "A fresh quote moved the marked prices. Check them, then confirm again.",
  back: "Back",
  editOrder: "Edit order",
  depositToTrade: "Deposit USDC to trade",
  // [Proposed] shown while the profile holds no USDC.
  depositNote: "This profile holds no USDC yet. Deposit USDC from your account to trade.",
  preflightChecking: "Checking with Imperial",
  preflightPassed: "Imperial's pre-check passed.",
  // [Proposed]
  preflightUnavailable:
    "Imperial's pre-check could not run. You can still confirm; Imperial checks the order again.",
  copyMessage: "Copy message",
  dismiss: "Dismiss",
  refusalNoText: "Imperial gave no reason.",
  refusalCode: (code: string): string => `Code ${code}`,
  // Blocks.
  reviewBlockedStale: "Orders are paused until prices refresh.",
  reviewBlockedHalted: "Trading in this market is halted.",
  reviewBlockedNoPrice: "This market has no current price.",
  reviewBlockedMarketData: "Market data is not available yet.",
  /** [Proposed] Opens on a cross margin profile are not supported in T6; closes still work. */
  crossMarginTitle: "Cross margin not supported yet",
  crossMarginBody:
    "This profile uses cross margin. The Chop opens positions on isolated margin profiles only for now. You can still close or protect open positions here.",
  // Position actions.
  positionHeading: (symbol: string): string => `Your ${symbol} position`,
  positionPicker: "Position",
  positionOption: (sideText: string, sizeText: string): string => `${sideText} ${sizeText} USD`,
  positionSizeShort: "Size",
  positionEntry: "Entry",
  positionLiquidation: "Liquidation",
  closePosition: "Close position",
  closePositionConfirm: "Confirm close",
  closePositionDescription:
    "Closes the whole position at the market price, within your slippage limit.",
  triggerNeedsPosition: (symbol: string): string =>
    `Open a position in ${symbol} to add take profit or stop loss.`,
  takeProfitHelp: "Closes the whole position when the mark reaches this price.",
  stopLossHelp: "Closes the whole position when the mark reaches this price.",
  reviewSummaryOpen: (
    sideText: string,
    typeText: string,
    collateralText: string,
    leverageText: string,
  ): string =>
    `${sideText}, ${typeText.toLowerCase()} order, ${collateralText} USDC at ${leverageText}`,
  reviewSummaryTrigger: (typeText: string, priceText: string): string =>
    `${typeText} at ${priceText}`,
  reviewSummaryClose: (sideText: string, sizeText: string): string =>
    `Close ${sideText.toLowerCase()} position, ${sizeText} USD`,
  takeProfitName: "Take profit",
  stopLossName: "Stop loss",
  exitEstimate: "Exit (est.)",
  feeChargedOnFill: "Charged on the fill",
  // Results.
  resultAcceptedTitle: "Imperial accepted this order",
  resultRestingTitle: "Order placed",
  resultRestingBody: "It rests on Imperial until the trigger price is reached.",
  resultDuplicateTitle: "Imperial already had this order",
  resultDuplicateBody: "Nothing new was placed.",
  resultClosedTitle: "Position closed",
  resultPartiallyClosedTitle: "Position partly closed",
  resultCloseFill: (sizeText: string, priceText: string): string =>
    `${sizeText} USD closed at ${priceText}.`,
  resultBuilderFee: (bpsText: string): string => `The Chop fee of ${bpsText} bp applied.`,
  resultNotSentTitle: "Order not sent",
  viewPositions: "View positions",
  newOrder: "New order",
  backToTicket: "Back to ticket",
  // Unknown outcome (passdown 2.4 b step 3).
  checkingTitle: "Checking order status",
  checkingBody: (reason: UnknownOutcomeReason): string => {
    switch (reason) {
      case "timeout":
        return "Imperial did not answer in time. The order may still have been placed, so it is not sent again.";
      case "connection_lost":
      case "no_answer":
        return "The connection dropped before an answer arrived. The order may have been placed, so it is not sent again.";
      case "imperial_unconfirmed":
      case "imperial_error":
        return "Imperial could not confirm the outcome. The order may have been placed, so it is not sent again.";
    }
  },
  checkFoundTitle: "Imperial shows activity since you confirmed",
  checkFoundBody: "Check these before sending another order.",
  checkNothingTitle: "Imperial shows no new order from this profile yet",
  checkNothingBody:
    "It can take a few seconds to appear. Check again before sending another order.",
  checkFailed: "Imperial could not be read. Try the check again before sending another order.",
  checkAgain: "Check again",
  checkOrderRow: (statusText: string, sizeText: string): string => `${statusText}, ${sizeText} USD`,
  checkPositionRow: (sideText: string, sizeText: string): string =>
    `Open ${sideText} position, ${sizeText} USD`,
  imperialSaid: "Imperial said:",
  // Mobile.
  mobileSheetTitle: (symbol: string): string => `Trade ${symbol}`,
  mobileOpenLong: "Long",
  mobileOpenShort: "Short",
  mobileActionsLabel: "Open the order ticket",
  // Signed out.
  previewNeedsWallet: "Connect a wallet to get a live quote, both fees and the liquidation price.",
} as const;

/** Text for an unknown or missing number in the review block. */
export const NOT_AVAILABLE_TEXT = "Not available";

/** The trade screen around the ticket (T6 layout; the full top bar and chart arrive with T10). */
export const TRADE_SCREEN_COPY = {
  markPrice: "Mark",
  dailyChange: "24h",
  fundingHourly: "Funding 1h",
  maximumLeverage: "Max leverage",
  minimumOrder: "Min order",
  // [Proposed] honest placeholders: no fake candles (passdown 2.6, chart loading).
  chartTitle: "Chart",
  chartNotBuilt: "The price chart for this market is not built yet.",
  positionsTitle: "Positions",
  positionsNotBuilt:
    "The positions, orders and history tables are not built yet. Your open position on this market shows in the order ticket.",
  marketNotFound: (symbol: string): string => `${symbol} is not listed on Imperial.`,
  marketLoadFailed: "Market data is unavailable",
  reduceOnlyTitle: "Closing orders only",
  reduceOnlyBody: (symbol: string): string =>
    `${symbol} accepts only orders that close or reduce a position on Imperial right now.`,
  asOf: (timeText: string): string => `As of ${timeText}`,
} as const;
