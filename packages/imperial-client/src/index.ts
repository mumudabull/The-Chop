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
  armadaMarketSummaryListSchema,
  armadaMarketSummarySchema,
  type ArmadaMarketSummary,
} from "./validators/armada-market-summary.js";
export type { components, operations, paths } from "./generated/imperial.js";
