// File: apps/web/src/lib/interface-copy.ts
// Purpose: single source for the interface strings defined by UX/UI passdown v2 sections 2.6 (state
// matrix) and 2.8 (microcopy bank), so every screen and the /dev/ui gallery show identical wording.
// Rules: sentence case, no em dashes, no buy or sell framing, no promised outcomes. Strings marked
// [Proposed] are not in the passdown yet and need owner review before T6, T7 or T10 ship them.

/** Formats a whole number of seconds for countdown copy ("12s"). Negative input is treated as zero. */
function formatSeconds(seconds: number): string {
  return `${String(Math.max(0, Math.ceil(seconds)))}s`;
}

/** Formats a countdown as minutes and zero-padded seconds ("0:17", "1:05"). */
function formatCountdown(secondsRemaining: number): string {
  const wholeSeconds = Math.max(0, Math.ceil(secondsRemaining));
  const minutes = Math.floor(wholeSeconds / 60);
  const seconds = wholeSeconds % 60;
  return `${String(minutes)}:${String(seconds).padStart(2, "0")}`;
}

/** Connect prompts shown when no wallet is connected or the session has expired (2.6, Disconnected). */
export const CONNECT_COPY = {
  connectWallet: "Connect wallet",
  connectWalletToTrade: "Connect wallet to trade",
  connectToSeeExactFees: "Connect to see exact fees",
  exploreMarkets: "Explore markets",
  tradeAMarket: "Trade a market",
  positionsPrompt: "Connect a wallet to see your positions.",
  ordersPrompt: "Connect a wallet to see your orders.",
  historyPrompt: "Connect a wallet to see your history.",
  fundingPrompt: "Connect a wallet to deposit or withdraw.",
  rewardsPrompt: "Connect a wallet to see your Imperial Points.",
} as const;

/** Empty-state titles (2.6, Empty). */
export const EMPTY_STATE_COPY = {
  boardMarkets: "No markets returned",
  chopCalculating: "CHOP data is being calculated",
  chartNoCandles: "No candles for this range",
  positions: "No open positions",
  orders: "No open orders",
  history: "No history yet",
  rewards: "No points yet this week",
} as const;

/** Error-state titles (2.6, Error). */
export const ERROR_STATE_COPY = {
  marketData: "Market data is unavailable",
  chopData: "CHOP data unavailable",
  chopDataDetail: "Prices still work.",
  chartData: "Chart data failed to load",
  points: "Points unavailable right now",
  source: "Source unavailable",
  // [Proposed] generic titles for the Positions, Orders and History error banners.
  positions: "Positions could not be loaded",
  orders: "Orders could not be loaded",
  history: "History could not be loaded",
  lastKnownValues: "Showing the last values we received.",
  retry: "Retry",
} as const;

/** Rate-limit copy (2.6, Rate-limited 429). */
export const RATE_LIMIT_COPY = {
  retryingIn: (seconds: number): string => `Rate-limited, retrying in ${formatSeconds(seconds)}`,
  quotesSlowed: (seconds: number): string =>
    `Quotes are slowed. Try again in ${formatSeconds(seconds)}.`,
  tryAgainIn: (seconds: number): string => `Try again in ${formatSeconds(seconds)}`,
  // [Proposed] chart and table notes while live updates are paused by a 429.
  liveUpdatesPaused: "Live updates are paused while requests are slowed.",
  refreshSlowed: "Refresh is slowed. Values update less often.",
} as const;

/** Status banners from halt and status data (2.6, additional status states). */
export const STATUS_BANNER_COPY = {
  stalePriceTitle: "Prices are delayed",
  stalePrice: (delaySeconds: number): string =>
    `Prices are delayed by ${formatSeconds(delaySeconds)}. Orders are paused until prices refresh.`,
  marketClosedTitle: "Market closed",
  marketClosed: "This market is closed. It reopens with the underlying market.",
  haltedTitle: "Trading halted",
  halted:
    "Trading in this market is halted. Open orders may be affected. See Imperial for details.",
  // [Proposed] the passdown names these three states without wording.
  backupLiquidityTitle: "Backup liquidity",
  backupLiquidity: "Imperial reports this market is on backup liquidity. See Imperial for details.",
  maintenanceTitle: "Planned maintenance",
  maintenance: "Imperial has planned maintenance. Trading may be unavailable during the window.",
  imperialUnreachableTitle: "Imperial cannot be reached",
  imperialUnreachable:
    "Orders are paused until the connection returns. Last known values are shown.",
} as const;

/** Order ticket copy that U0 primitives already need (2.4 b and 2.8). */
export const TICKET_COPY = {
  quoteExpiresIn: (secondsRemaining: number): string =>
    `This quote is an estimate. It expires in ${formatCountdown(secondsRemaining)}.`,
  quoteExpired:
    "Quote expired. Your order will go through at the live price within your slippage limit.",
  fillRule:
    "A market order fills at execution, never worse than your slippage limit. Any part that cannot fill inside the limit is cancelled.",
  refusalHeading: "Imperial did not accept this order",
  sendingToImperial: "Sending to Imperial",
  checkingOrderStatus: "Checking order status",
} as const;

/** Session copy (2.6, Session row). [Proposed] wording for the re-sign sheet. */
export const SESSION_COPY = {
  expiredTitle: "Your session ended",
  expiredBody: "Sign the message again to continue. Your order draft is kept.",
  // [Proposed] shown when chop-api or Imperial refused the session before its expiry time.
  rejectedBody: "Imperial no longer accepts this session. Sign the message again to continue.",
  signAgain: "Sign again",
  notNow: "Not now",
  signInAgain: "Sign in again",
  signInFailedTitle: "Sign-in did not complete",
  signInThrottled: (seconds: number): string =>
    `Too many sign-in attempts. Try again in ${formatSeconds(seconds)}.`,
} as const;

/**
 * Wallet connect and sign-in copy (2.4 e, T4). The two security lines are the passdown's wording; the rest is
 * [Proposed] for owner review.
 */
export const SIGN_IN_COPY = {
  connectTitle: "Connect a wallet",
  connectDescription: "Choose a Solana wallet. You sign one message to start a session.",
  privateKeyNotice: "The Chop never asks for your private key or seed phrase.",
  noWalletsTitle: "No Solana wallet found",
  noWalletsBody:
    "Install a Solana wallet such as Phantom, Solflare or Backpack in this browser, then reload this page.",
  walletListLabel: "Wallets in this browser",
  openingWallet: (walletName: string): string => `Waiting for ${walletName}`,
  signInTitle: "Sign in with your wallet",
  signInDescription: "Your wallet will ask you to sign the message below.",
  messageLabel: "Message to sign",
  messageNotTransaction: "This is a message, not a transaction. It costs nothing.",
  sessionScope: "Your session lives in this tab only. Reloading or closing the tab signs you out.",
  preparingMessage: "Preparing the message",
  signMessage: "Sign message",
  waitingForSignature: "Waiting for your wallet",
  signingIn: "Signing in",
  useAnotherWallet: "Use another wallet",
  tryAgain: "Try again",
  walletDeclined: "Your wallet did not sign the message. Nothing was sent.",
  walletNoAccount:
    "This wallet did not share a Solana account. Unlock it or add an account, then try again.",
  walletCannotSign: "This wallet cannot sign messages, so it cannot be used to sign in.",
  walletAlteredMessage:
    "The wallet changed the message before signing it, so the signature cannot be used to sign in.",
  walletSaid: (walletMessage: string): string => `Your wallet said: ${walletMessage}`,
} as const;

/** Account menu copy (2.4 e: address, profile, disconnect). [Proposed] wording. */
export const ACCOUNT_MENU_COPY = {
  openMenu: (shortAddress: string): string => `Account ${shortAddress}`,
  walletAddress: "Wallet address",
  copyAddress: "Copy address",
  idleUsdc: "Idle USDC",
  idleUsdcCaption: "Across profiles 0 to 5. Collateral in open positions is not included.",
  balancesUnavailable: "Balance unavailable right now",
  disconnect: "Disconnect",
} as const;

/** Rewards copy (2.4 d and 2.8). */
export const REWARDS_COPY = {
  stakingPreview: "Staking opens after the new official contract is announced.",
  shellPointsFooter:
    "Shell Points have no promised cash value, are not a security, and are not an airdrop promise. Imperial does not award points for holding or staking $SNIBBU.",
  previewLabel: "Preview",
} as const;

/** Labels used by data freshness and accessibility helpers. */
export const DATA_LABEL_COPY = {
  asOf: "as of",
  notAvailable: "Not available",
  loading: "Loading",
  gain: "gain",
  loss: "loss",
} as const;

/** App shell copy (passdown 2.2 and 2.9 U1): skip link, navigation landmarks and the phone menu sheet. */
export const SHELL_COPY = {
  skipToContent: "Skip to content",
  wordmark: "The Chop",
  wordmarkByline: "by Snibbu",
  primaryNavigationLabel: "Primary",
  phoneTabsLabel: "Sections",
  openMenu: "Open menu",
  menuTitle: "Menu",
  footerNavigationLabel: "Footer",
  snibbuSiteLink: "snibbu.fun",
  snibbuXLink: "Snibbu on X",
  opensInNewTab: "(opens in a new tab)",
} as const;

/**
 * DataChip copy (passdown 2.5: Live, Delayed, Fallback, Offline, Rate-limited; shows source and age).
 * [Proposed] sentences beyond the state names; the passdown names the states without wording. Footer copy
 * describes the source without naming the venue (passdown 2.10 item 9).
 */
export const DATA_CHIP_COPY = {
  chipPrefix: "Data",
  stateLabels: {
    live: "Live",
    fallback: "Fallback",
    delayed: "Delayed",
    rate_limited: "Rate-limited",
    offline: "Offline",
    checking: "Checking",
  },
  sourceLabels: {
    stream: "Live price stream",
    rest: "Market list polling",
  },
  sourceHeading: "Source",
  pricesUpdatedHeading: "Prices updated",
  marketsHeading: "Markets",
  live: (ageText: string): string => `Prices are streaming. Last update ${ageText} ago.`,
  fallback: (ageText: string): string =>
    `The live stream is down. Prices refresh from the market list. Last update ${ageText} ago.`,
  delayed: (ageText: string): string =>
    `Prices are older than expected. Last update ${ageText} ago.`,
  rateLimitedWithoutWait: "Requests are slowed. Prices update less often.",
  offline: "No current prices.",
  checking: "Checking market data.",
  notConfigured: "The market data service is not set up for this site.",
  serviceUnreachable: "The Chop's data service cannot be reached.",
  retryingIn: (seconds: number): string =>
    `Retrying in ${String(Math.max(1, Math.ceil(seconds)))}s.`,
  stateAnnouncement: (stateLabel: string): string => `Market data: ${stateLabel}`,
} as const;

/**
 * All markets list and MarketChip strip copy (passdown 2.4 a "All markets" tab and 2.9 U2; spec v1 3.1). Column
 * names, the search placeholder and the empty search result follow spec v1; the rest is [Proposed] for owner
 * review. Category labels match Imperial's market groups. Nothing here ranks markets or suggests a trade.
 */
export const MARKET_LIST_COPY = {
  sectionTitle: "All markets",
  sectionDescription:
    "Every market listed on Imperial, sorted by symbol. Prices come from The Chop's data service.",
  searchLabel: "Search markets",
  searchPlaceholder: "Search by symbol or name",
  searchShortcutHint: "Press / to search",
  categoryGroupLabel: "Filter by category",
  categoryLabels: {
    all: "All",
    crypto: "Crypto",
    equities: "Equities",
    commodities: "Commodities",
    fx: "FX",
    rates: "Rates",
    pre_ipo: "Pre-IPO",
    other: "Other",
  },
  otherCategoryDescription:
    "Markets The Chop has not assigned a category to yet. They trade the same way as every other market.",
  tableCaption:
    "All markets listed on Imperial with mark price, 24 hour change, funding and status",
  columnMarket: "Market",
  columnCategory: "Category",
  columnMark: "Mark",
  column24h: "24h",
  columnFunding: "Funding 1h",
  columnMaxLeverage: "Max lev.",
  columnStatus: "Status",
  columnTrade: "Trade",
  sortBy: (columnName: string): string => `Sort by ${columnName}`,
  tradeAction: "Trade",
  tradeMarketLabel: (symbol: string): string => `Trade ${symbol}`,
  marketCount: (count: number): string => `${String(count)} ${count === 1 ? "market" : "markets"}`,
  filteredCount: (shownCount: number, totalCount: number): string =>
    `Showing ${String(shownCount)} of ${String(totalCount)} markets`,
  noSearchMatch: (query: string): string => `No market matches "${query}".`,
  noCategoryMatch: "No markets in this category right now.",
  clearSearch: "Clear search",
  showAllCategories: "Show all categories",
  loadingLabel: "markets",
  pricesDelayedCaption: "Prices delayed",
  lastKnownAsOf: (timeText: string): string =>
    `Showing the last prices received, as of ${timeText}.`,
  status: {
    halted: "Halted",
    maintenance: "Maintenance",
    backupLiquidity: "Backup liquidity",
    reduceOnly: "Reduce only",
    noHalt: "No halt",
    notChecked: "Not checked",
    checking: "Checking",
  },
  statusDescriptions: {
    halted: "Imperial reports trading in this market is halted. Open orders may be affected.",
    haltedWithFills:
      "Imperial reports this market is halted but keeps filling orders up to a limit during the halt.",
    maintenance: "Imperial has announced a halt for planned maintenance.",
    backupLiquidity: "Imperial reports this market is trading on backup liquidity.",
    reduceOnly: "Imperial only accepts orders that reduce an open position in this market.",
    noHalt: "Imperial reported no halt when this market was last checked.",
    notChecked:
      "Halt status is checked for markets on screen, a few at a time. It has not been checked for this one yet.",
    staleCheck: "This is an earlier answer; a fresh check was not possible.",
  },
  statusFootnote:
    "Status shows Imperial's halt flags for the markets on screen, checked a few at a time and refreshed every minute, and whether a market only accepts orders that reduce a position. No halt means none was reported at the last check. An asterisk marks an earlier answer, used when a fresh check was not possible.",
  closedMarketsNote:
    "Equity, commodity, FX, rates and pre-IPO markets can refuse market orders while the underlying market is closed. Imperial does not publish that state, so it is not shown here.",
  haltChecksPaused: (seconds: number): string =>
    `Halt checks are paused while requests are slowed. Resuming in ${formatSeconds(seconds)}.`,
  stripLabel: "Markets",
  stripChopGroupLabel: "CHOP Index markets",
  allMarketsButton: "All markets",
  pickerTitle: "Choose a market",
  pickerDescription: "Search every market listed on Imperial.",
  pickerResultsLabel: "Markets",
  pickerUnavailable: "The market list is not available right now.",
  currentMarket: "Current market",
  notListedTitle: (symbol: string): string => `${symbol} is not listed on Imperial`,
  notListedBody:
    "Imperial's market list does not include this symbol right now. Choose a market from the list above.",
} as const;

/** Placeholder copy for routes whose screens are built by later tasks (passdown 2.9). */
export const PLACEHOLDER_COPY = {
  notBuiltYet: "Not built yet",
  boardTitle: "Board",
  tradeTitle: "Trade",
  tradeDescription: (symbol: string): string =>
    `The trade terminal for ${symbol} is not built yet. It will show the chart, the order ticket and your positions for this market.`,
  portfolioTitle: "Portfolio",
  portfolioDescription:
    "Positions, open orders, history and risk guardrails will appear here after wallet sign-in is built.",
  rewardsTitle: "Rewards",
  rewardsDescription:
    "Imperial Points and Snibbu Shell Points will appear here, kept separate. Rewards ship in preview first.",
  notFoundTitle: "Page not found",
  notFoundDescription: "This page does not exist. Check the address or go back to the Board.",
  backToBoard: "Go to the Board",
} as const;

/**
 * Transparency page copy (passdown 1.4 item 7 and 2.2). [Proposed] wording; sections without a live
 * source say so plainly instead of showing invented numbers.
 */
export const TRANSPARENCY_COPY = {
  title: "Transparency",
  introduction:
    "What The Chop reads, where it reads it from, and when it was last updated. Values on this page come from the source at the time shown.",
  dataSourcesHeading: "Market data",
  dataSourcesDescription:
    "Prices and the market list come from Imperial through The Chop's data service, which reports how fresh they are.",
  stateRow: "Status",
  sourceRow: "Price source",
  pricesUpdatedRow: "Prices updated",
  marketListUpdatedRow: "Market list updated",
  marketCountRow: "Markets listed",
  streamRow: "Live stream",
  streamConnected: "Connected",
  streamDisconnected: "Not connected",
  feesHeading: "Fees",
  feesDescription:
    "Every order will show Imperial's fee and The Chop's builder fee as separate lines before you submit.",
  imperialFeeRow: "Imperial fee",
  builderFeeRow: "The Chop builder fee",
  builderFeesCollectedRow: "Builder fees collected",
  feesNotLive: "Shown when trading opens",
  custodyHeading: "What The Chop does not do",
  custodyStatements: [
    "The Chop never holds your funds. Deposits and positions live on Imperial.",
    "The Chop never asks for your private key or seed phrase.",
    "The Chop does not rank traders by profit.",
  ],
  ledgerHeading: "Shell Points ledger",
  ledgerDescription:
    "Shell Points rules and the weekly ledger will be published here when Rewards opens in preview.",
  ledgerNotLive: "Not published yet",
} as const;

/**
 * Deposit and withdraw copy (T5). Notices, the fee row and the step and failure lines follow the UX/UI spec v1 section
 * 3.4 and passdown v2 2.4 e; the rest is [Proposed] for owner review.
 */
export const FUNDS_COPY = {
  depositTitle: "Deposit USDC",
  withdrawTitle: "Withdraw USDC",
  modeLabel: "Deposit or withdraw",
  depositTab: "Deposit",
  withdrawTab: "Withdraw",
  toProfileLabel: "To profile",
  fromProfileLabel: "From profile",
  profileOption: (profileIndex: number): string => `Profile ${String(profileIndex)}`,
  crossMode: "Cross",
  isolatedMode: "Isolated",
  amountLabel: "Amount",
  amountShortcutsLabel: "Amount shortcuts",
  walletBalance: (amountText: string): string => `Wallet balance ${amountText} USDC`,
  walletBalanceUnavailable: "Wallet balance unavailable right now",
  withdrawableNowLabel: "Withdrawable now",
  equityLabel: "Equity",
  equityCaption: "Profile USDC plus Cross margin equity. Isolated positions are not included.",
  crossMarginUnavailable:
    "Cross margin could not be read, so only the profile's own USDC is counted.",
  quarterShare: "25%",
  halfShare: "50%",
  maximumShare: "Max",
  usdcOnlyNotice: "Only USDC can be deposited here. Native SOL is not supported.",
  profitHoldNotice: "Some realized profit can be held for a few hours before it can be withdrawn.",
  heldProfitUntil: (amountText: string): string => `${amountText} USDC of profit is held until`,
  heldProfitNoTime: (amountText: string): string => `${amountText} USDC of profit is held for now.`,
  liquidationPending:
    "This account is being liquidated. Withdrawals may be refused until it finishes.",
  networkFeeLabel: "Network fee",
  networkFeePaidByImperial: "Paid by Imperial",
  networkFeePaidByWallet: "Paid from your wallet in SOL",
  youWillSignLabel: "You will sign",
  youWillSign: "One transaction in your wallet",
  depositButton: (amountText: string): string => `Deposit ${amountText} USDC`,
  withdrawButton: (amountText: string): string => `Withdraw ${amountText} USDC`,
  depositButtonEmpty: "Deposit",
  withdrawButtonEmpty: "Withdraw",
  amountZero: "Enter an amount above zero.",
  amountInvalid: "Enter an amount with up to 6 decimals.",
  amountAboveWallet: (amountText: string): string =>
    `That is more than your wallet holds (${amountText} USDC).`,
  amountAboveWithdrawable: (amountText: string): string =>
    `That is more than you can withdraw now (${amountText} USDC).`,
  overviewLoading: "balances",
  overviewFailedTitle: "Balances could not be loaded",
  stepsLabel: "Progress",
  stepPreparing: "Preparing the transaction",
  stepConfirmInWallet: "Confirm in your wallet",
  stepWaitingForSignature: (walletName: string): string =>
    `Waiting for your signature in ${walletName}`,
  stepSubmitting: "Submitting to Solana",
  stepConfirming: "Waiting for Solana to confirm",
  deposited: (amountText: string, profileIndex: number): string =>
    `Deposited ${amountText} USDC to profile ${String(profileIndex)}`,
  withdrew: (amountText: string, profileIndex: number): string =>
    `Withdrew ${amountText} USDC from profile ${String(profileIndex)}`,
  viewOnExplorer: "View on Solana Explorer",
  signatureLabel: "Transaction signature",
  done: "Done",
  tryAgain: "Try again",
  editAmount: "Edit amount",
  declinedTitle: "You declined the signature in your wallet.",
  declinedDetail: "Nothing was sent.",
  notConfirmedTitle: "The transaction didn't confirm.",
  notConfirmedExpiredDetail:
    "Solana did not include it before it expired, so nothing was moved. You can try again.",
  notConfirmedFailedDetail: "Solana processed it with an error, so nothing was moved.",
  stillPendingTitle: "Solana has not confirmed the transaction yet.",
  stillPendingDetail:
    "It may still land. Check the explorer before trying again, so the same amount is not moved twice.",
  outcomeUnknownDetail:
    "The answer to the submit was lost. The Chop is following the transaction by its signature and will not send it again.",
  refusedTitle: "Imperial did not accept this request",
  buildFailedTitle: "The transaction could not be prepared",
  submitFailedTitle: "The transaction was not sent",
  cannotSignTransactions:
    "This wallet cannot sign this kind of transaction. Use a wallet such as Phantom, Solflare or Backpack.",
  transactionAltered:
    "Your wallet changed the transaction before signing it, so it was not sent. Nothing was moved. Turn off any wallet setting that adds fees or instructions, then try again.",
  walletNotConnected:
    "Your wallet is no longer connected to this page. Sign in again, then try again.",
  sessionEnded: "Your session ended. Sign the message again, then try again.",
  signedTooLate:
    "The transaction expired while it waited for your signature, so it was not sent. Nothing was moved.",
  walletWouldPayFee:
    "Imperial prepared a transaction that would charge your wallet the network fee, so it was not sent to your wallet. Nothing was moved.",
  walletSaid: (walletMessage: string): string => `Your wallet said: ${walletMessage}`,
  headerBalanceLabel: (profileIndex: number): string => `Profile ${String(profileIndex)}`,
  headerBalanceUnavailable: "Balance unavailable",
  headerDepositButton: "Deposit",
  headerWithdrawButton: "Withdraw",
  headerBalanceDescription:
    "Idle USDC in the selected profile. Collateral in open positions is not included.",
  headerBalanceGroupLabel: "Profile balance and transfers",
  headerTransferInProgress: "Transfer in progress",
  headerTransferFinished: "Transfer finished",
  headerTransferNeedsAttention: "Transfer not completed",
} as const;

/**
 * CHOP Index section of the Board (T8 grading). [Proposed] wording, owner review pending. Grades describe
 * how sideways a market has been; no string calls a grade good, bad, strong or weak, or links it to a side.
 */
export const CHOP_INDEX_COPY = {
  sectionTitle: "CHOP Index",
  sectionDescription:
    "Every tracked market gets a CHOP grade from A to D each day, from how sideways it has traded over the last 14 days. A is deep chop, D is a one-way move.",
  headlineLabel: "Headline index",
  headlineDescription: "Half crypto, half stocks, each half split evenly across its markets.",
  basketCountSuffix: "markets",
  scoreLabel: "Score",
  gradeLabel: "Grade",
  marketsHeading: "Market grades",
  marketColumn: "Market",
  gradeColumn: "Grade",
  scoreColumn: "CHOP score, 30 days",
  regimeColumn: "Regime",
  moveColumn: "14-day move",
  previewColumn: "Today so far",
  tradeColumn: "Trade",
  tradeAction: "Trade",
  previewNotAvailable: "Not yet",
  previewDescription:
    "Today so far is a live preview from the forming daily candle. The grade, regime and streak only change at the 00:00 UTC close.",
  asOfPrefix: "Grades as of the",
  asOfSuffix: "close (00:00 UTC)",
  computedPrefix: "Computed",
  sourceLine: "Daily candles from Pyth Benchmarks. Refreshed every 15 minutes.",
  scaleHeading: "How grades are set",
  scaleDescription:
    "The grade buckets the 0 to 100 CHOP score on the same lines the trade chart draws. A market enters the Snibbu range at 61.8, which is also where grade A starts.",
  snibbuZoneLabel: "Snibbu range from 61.8",
  scaleArtCaption: "Grade A is crab weather: prices go back and forth and get nowhere.",
  unavailableTitle: "CHOP grades are not available right now",
  unavailableDescription:
    "The price history behind the grades could not be loaded. The page tries again every 15 minutes.",
  marketUnavailable: "No grade",
  basketIncompletePrefix: "Waiting on",
  streakApproximateSuffix: "+",
  sparklineDescriptionPrefix: "CHOP score over the last",
} as const;
