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
