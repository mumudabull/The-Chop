// File: packages/imperial-client/src/index.ts
// Purpose: public entry point of @the-chop/imperial-client. chop-api imports everything Imperial-related from
// here; apps/web must never import this package (the browser talks only to chop-api).

export {
  DEFAULT_TIMEOUT_MILLISECONDS,
  IMPERIAL_PRODUCTION_BASE_URL,
  ImperialClient,
  type FetchImplementation,
  type ImperialClientEvent,
  type ImperialClientOptions,
} from "./client.js";
export {
  ImperialApiError,
  isImperialApiError,
  redactSecrets,
  type AbortedFailure,
  type ImperialFailure,
  type ImperialFailureKind,
  type ImperialOperationReference,
  type ImperialRefusalFailure,
  type InvalidResponseFailure,
  type NetworkFailure,
  type NotFoundFailure,
  type RateLimitedFailure,
  type ServerFailure,
  type TimeoutFailure,
  type UnauthorizedFailure,
  type ValidationFailure,
} from "./errors.js";
export type {
  ImperialAuthorization,
  ImperialCommonRequestOptions,
  ImperialHttpMethod,
  ImperialOperation,
  ImperialPath,
  ImperialPathWithMethod,
  ImperialRequestOptions,
  ImperialResponse,
  ImperialResponseValidator,
  ImperialSuccessBody,
} from "./operation-types.js";
export {
  DEFAULT_TOKEN_BUCKET_OPTIONS,
  IMPERIAL_DOCUMENTED_RATE_LIMIT,
  TokenBucketRateLimiter,
  type TokenBucketOptions,
  type TokenReservation,
} from "./rate-limiter.js";
export { DEFAULT_RETRY_POLICY, type RetryPolicyOptions } from "./retry-policy.js";
export {
  armadaMarketListingListValidator,
  armadaMarketListingSchema,
  parseArmadaMarketListings,
  type ArmadaMarketListing,
  type ArmadaMarketListingParseResult,
} from "./validators/armada-market-listing.js";
export {
  MAXIMUM_TRANSACTION_BASE64_LENGTH,
  armadaMarginWithdrawalSchema,
  buildDepositTxResponseSchema,
  profileSummarySchema,
  profilesResponseSchema,
  type ArmadaMarginWithdrawalView,
  type ProfileSummary,
  type ValidatedArmadaMarginWithdrawal,
  type ValidatedBuildDepositTx,
  type ValidatedProfileSummary,
  type ValidatedProfilesResponse,
} from "./validators/funds.js";
export { haltStatusSchema, type ValidatedHaltStatus } from "./validators/halt-status.js";
export {
  mobileBalancesResponseSchema,
  mobileConnectResponseSchema,
  mobileExchangeResponseSchema,
  profileUsdcBalanceSchema,
  revokeResponseSchema,
  type ValidatedMobileBalances,
  type ValidatedMobileExchange,
  type ValidatedProfileUsdcBalance,
} from "./validators/mobile-session.js";
export {
  DEFAULT_MARKET_STREAM_TIMINGS,
  ImperialMarketStream,
  MARKET_STREAM_PATH,
  buildMarketStreamUrl,
  nodeWebSocketConnector,
  type ImperialMarketStreamOptions,
  type MarketStreamConnection,
  type MarketStreamConnectionHandlers,
  type MarketStreamConnector,
  type MarketStreamEvent,
  type MarketStreamState,
  type MarketStreamTimings,
} from "./market-stream/market-stream.js";
export type { ArmadaTicker } from "./market-stream/market-stream-frames.js";
export {
  armadaMarketSummaryListSchema,
  armadaMarketSummarySchema,
  type ArmadaMarketSummary,
} from "./validators/armada-market-summary.js";
export {
  armadaOpenFundingSchema,
  builderSummarySchema,
  liquidationPreviewSchema,
  liveOrdersResponseSchema,
  mobileOrderResponseSchema,
  openAvailabilitySchema,
  orderHistoryResponseSchema,
  positionsResponseSchema,
  preflightResponseSchema,
  tradingProfilesResponseSchema,
  servedQuoteSchema,
  type ValidatedArmadaOpenFunding,
  type ValidatedArmadaQuote,
  type ValidatedBuilderSummary,
  type ValidatedCloseFill,
  type ValidatedLiquidationPreview,
  type ValidatedLiveOrder,
  type ValidatedLiveOrders,
  type ValidatedMobileOrderResponse,
  type ValidatedOpenAvailability,
  type ValidatedOpenPosition,
  type ValidatedOrderHistory,
  type ValidatedOrderHistoryRow,
  type ValidatedPositions,
  type ValidatedPreflightResponse,
  type ValidatedProfile,
  type ValidatedProfiles,
  type ValidatedServedQuote,
} from "./validators/trading.js";
export type { components, operations, paths } from "./generated/imperial.js";
