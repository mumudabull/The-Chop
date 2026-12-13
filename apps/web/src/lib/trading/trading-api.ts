// File: apps/web/src/lib/trading/trading-api.ts
// Purpose: the browser side of chop-api's order ticket routes (T6) and the two public market reads the ticket needs.
// Every response is validated with Zod before use. Signed reads and writes take the JWT from the memory session
// store for one request and hand it to requestChopApi; a session-ending 401 marks the session rejected so the
// re-sign sheet opens with the draft kept. Order placement is sent exactly once: no function here retries, and a
// request whose outcome cannot be known (no answer, an unreadable answer, a proxy error) is reported as `unknown` so
// the ticket checks Imperial before allowing another submit.

import { z } from "zod";
import {
  requestChopApi,
  type ChopApiFailure,
  type ChopApiResult,
} from "../chop-api/chop-api-request";
import { sessionStore, type SessionAuthorization } from "../session/session-store";

/* Shared ----------------------------------------------------------------------------------------------------- */

const isoTimestampSchema = z.iso.datetime({ offset: true });
// z.number() refuses Infinity and NaN in Zod 4.
const finiteNumberSchema = z.number();
const nullableFiniteNumberSchema = finiteNumberSchema.nullable();

/** HTTP 401 codes from chop-api that mean the session is over (same set as session-api.ts). */
const SESSION_ENDED_CODES: ReadonlySet<string> = new Set([
  "SESSION_INVALID",
  "SESSION_WALLET_MISMATCH",
  "MISSING_SESSION",
]);

function markRejectedOnSessionFailure<Data>(
  result: ChopApiResult<Data>,
  authorization: SessionAuthorization,
): ChopApiResult<Data> {
  if (!result.ok && result.failure.status === 401 && SESSION_ENDED_CODES.has(result.failure.code)) {
    sessionStore.markRejected(authorization.wallet);
  }
  return result;
}

/* Public market data ------------------------------------------------------------------------------------------ */

const marketSchema = z.object({
  symbol: z.string().min(1),
  marketId: z.number().int(),
  markPrice: nullableFiniteNumberSchema,
  dailyPriceChangePercent: nullableFiniteNumberSchema,
  bestBid: nullableFiniteNumberSchema,
  bestAsk: nullableFiniteNumberSchema,
  priceSource: z.enum(["stream", "rest"]).nullable(),
  priceObservedAt: isoTimestampSchema.nullable(),
  fundingRateHourlyPercent: nullableFiniteNumberSchema,
  referenceFundingRateHourlyPercent: nullableFiniteNumberSchema,
  volume24hUsd: nullableFiniteNumberSchema,
  openInterest: nullableFiniteNumberSchema,
  maxLeverage: finiteNumberSchema.positive(),
  crossMaxLeverage: finiteNumberSchema.nonnegative(),
  reduceOnly: z.boolean(),
  priceDecimals: z.number().int().min(0).max(12),
  sizeDecimals: z.number().int().min(0).max(12),
  minOrderUsd: finiteNumberSchema.nonnegative(),
  minBaseAmount: finiteNumberSchema.nonnegative(),
  listedAt: isoTimestampSchema.nullable(),
});

const marketResponseSchema = z.object({
  status: z.object({
    state: z.enum(["live", "fallback", "delayed", "rate_limited", "offline"]),
    priceSource: z.enum(["stream", "rest"]).nullable(),
    pricesUpdatedAt: isoTimestampSchema.nullable(),
    catalogUpdatedAt: isoTimestampSchema.nullable(),
  }),
  market: marketSchema,
});

export type TradeMarket = z.infer<typeof marketSchema>;
export type MarketResponse = z.infer<typeof marketResponseSchema>;

const haltResponseSchema = z.object({
  halt: z.object({
    symbol: z.string(),
    halted: z.boolean(),
    planned: z.boolean(),
    warehoused: z.boolean(),
    failover: z.boolean(),
    haltedSince: isoTimestampSchema.nullable(),
    observedAt: isoTimestampSchema,
    stale: z.boolean(),
  }),
});

export type MarketHalt = z.infer<typeof haltResponseSchema>["halt"];

/** GET /v1/markets/:symbol, chop-api's cached view of one market (leverage limits, minimum size, mark). */
export function fetchMarket(
  symbol: string,
  signal?: AbortSignal,
): Promise<ChopApiResult<MarketResponse>> {
  return requestChopApi({
    path: `/v1/markets/${encodeURIComponent(symbol)}`,
    responseSchema: marketResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
}

/** GET /v1/markets/:symbol/halt. */
export async function fetchMarketHalt(
  symbol: string,
  signal?: AbortSignal,
): Promise<ChopApiResult<MarketHalt>> {
  const result = await requestChopApi({
    path: `/v1/markets/${encodeURIComponent(symbol)}/halt`,
    responseSchema: haltResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return result.ok ? { ok: true, data: result.data.halt } : result;
}

/* Ticket configuration ---------------------------------------------------------------------------------------- */

const builderFeeInactiveReasons = [
  "not_configured",
  "verifying",
  "unknown_code",
  "deactivated",
  "rate_mismatch",
  "unverified",
] as const;

export type BuilderFeeInactiveReason = (typeof builderFeeInactiveReasons)[number];

const builderFeeViewSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("active"), feeBps: finiteNumberSchema.min(0).max(10) }),
  z.object({ status: z.literal("inactive"), reason: z.enum(builderFeeInactiveReasons) }),
]);

export type BuilderFeeView = z.infer<typeof builderFeeViewSchema>;

const tradingConfigSchema = z.object({
  builderFee: builderFeeViewSchema,
  defaults: z.object({
    leverageCap: finiteNumberSchema.min(1),
    slippageBps: z.number().int().min(1).max(10_000),
  }),
});

export type TradingConfig = z.infer<typeof tradingConfigSchema>;

/** GET /v1/trading/config: builder fee status and the ticket's defaults. Public. */
export function fetchTradingConfig(signal?: AbortSignal): Promise<ChopApiResult<TradingConfig>> {
  return requestChopApi({
    path: "/v1/trading/config",
    responseSchema: tradingConfigSchema,
    ...(signal === undefined ? {} : { signal }),
  });
}

/* Preview ----------------------------------------------------------------------------------------------------- */

const tradePreviewSchema = z.object({
  symbol: z.string(),
  side: z.enum(["long", "short"]),
  orderType: z.enum(["market", "limit"]),
  collateralUsd: finiteNumberSchema,
  leverage: finiteNumberSchema,
  notionalUsd: finiteNumberSchema,
  quote: z.object({
    quoteId: z.string().min(1),
    servedAt: z.number().int(),
    expiresAt: z.number().int(),
    markPrice: finiteNumberSchema,
    estimatedEntryPrice: finiteNumberSchema,
    priceImpactBps: finiteNumberSchema,
    bookAgeMilliseconds: finiteNumberSchema,
  }),
  fees: z.object({
    notionalUsd: finiteNumberSchema,
    imperialFeeBps: finiteNumberSchema,
    imperialFeeUsd: finiteNumberSchema,
    builderFeeBps: nullableFiniteNumberSchema,
    builderFeeUsd: nullableFiniteNumberSchema,
    totalFeeUsd: finiteNumberSchema,
    roundTripFeeBps: finiteNumberSchema,
    breakEvenMovePercent: finiteNumberSchema,
    builderFee: builderFeeViewSchema,
  }),
  liquidation: z.discriminatedUnion("available", [
    z.object({
      available: z.literal(true),
      price: nullableFiniteNumberSchema,
      entryPrice: nullableFiniteNumberSchema,
      distancePercent: nullableFiniteNumberSchema,
      collateralAtRiskUsd: finiteNumberSchema,
      seat: z.string().nullable(),
    }),
    z.object({
      available: z.literal(false),
      reason: z.enum(["not_projectable", "preview_failed"]),
    }),
  ]),
  availability: z.discriminatedUnion("checked", [
    z.object({ checked: z.literal(true), available: z.boolean(), reason: z.string().nullable() }),
    z.object({ checked: z.literal(false) }),
  ]),
});

export type TradePreview = z.infer<typeof tradePreviewSchema>;

export interface TradePreviewRequest {
  readonly profileIndex: number;
  readonly symbol: string;
  readonly side: "long" | "short";
  readonly orderType: "market" | "limit";
  /** Decimal text, as typed. */
  readonly collateralUsd: string;
  readonly leverage: number;
  /** Decimal text; required for a limit preview. */
  readonly limitPrice: string | null;
}

/** A stable key for a preview request, so a refresher can tell when the inputs changed. */
export function tradePreviewRequestKey(request: TradePreviewRequest): string {
  return [
    request.profileIndex,
    request.symbol,
    request.side,
    request.orderType,
    request.collateralUsd,
    request.leverage,
    request.limitPrice ?? "",
  ].join("|");
}

/**
 * GET /v1/trading/preview. Returns null when there is no session: chop-api prices drafts only for a signed-in wallet,
 * so the ticket shows "Connect to see exact fees" instead of invented numbers.
 */
export async function fetchTradePreview(
  request: TradePreviewRequest,
  signal?: AbortSignal,
): Promise<ChopApiResult<TradePreview> | null> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return null;
  }
  const query = new URLSearchParams({
    wallet: authorization.wallet,
    profileIndex: String(request.profileIndex),
    symbol: request.symbol,
    side: request.side,
    orderType: request.orderType,
    collateralUsd: request.collateralUsd,
    leverage: String(request.leverage),
  });
  if (request.limitPrice !== null) {
    query.set("limitPrice", request.limitPrice);
  }
  const result = await requestChopApi({
    path: `/v1/trading/preview?${query.toString()}`,
    bearerToken: authorization.jwt,
    responseSchema: tradePreviewSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return markRejectedOnSessionFailure(result, authorization);
}

/* Account ----------------------------------------------------------------------------------------------------- */

const positionViewSchema = z.object({
  id: z.string().min(1),
  symbol: z.string(),
  side: z.enum(["long", "short", "unknown"]),
  profileIndex: z.number().int().nullable(),
  sizeUsd: nullableFiniteNumberSchema,
  entryPrice: nullableFiniteNumberSchema,
  markPrice: nullableFiniteNumberSchema,
  liquidationPrice: nullableFiniteNumberSchema,
  collateralUsd: nullableFiniteNumberSchema,
  openedAt: isoTimestampSchema.nullable(),
  lastActionAt: isoTimestampSchema.nullable(),
});

export type TradePosition = z.infer<typeof positionViewSchema>;

const tradingAccountSchema = z.object({
  profile: z.object({
    profileIndex: z.number().int().min(0).max(5),
    marginMode: z.enum(["isolated", "cross", "unknown"]),
    positionMode: z.enum(["one_way", "hedge", "unknown"]),
  }),
  // The cross-margin account's Armada balance an isolated open draws from before idle profile USDC; null = unknown.
  openFunding: z.object({ armadaDrawableUsd: finiteNumberSchema.min(0).nullable() }),
  positions: z.array(positionViewSchema),
});

export type TradingAccount = z.infer<typeof tradingAccountSchema>;

/** GET /v1/trading/account: the profile's margin mode and its open positions on this market. */
export async function fetchTradingAccount(
  symbol: string,
  profileIndex: number,
  signal?: AbortSignal,
): Promise<ChopApiResult<TradingAccount> | null> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return null;
  }
  const query = new URLSearchParams({
    wallet: authorization.wallet,
    profileIndex: String(profileIndex),
    symbol,
  });
  const result = await requestChopApi({
    path: `/v1/trading/account?${query.toString()}`,
    bearerToken: authorization.jwt,
    responseSchema: tradingAccountSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return markRejectedOnSessionFailure(result, authorization);
}

const orderCheckOrderSchema = z.object({
  orderPda: z.string(),
  side: z.string(),
  orderType: z.string(),
  action: z.string(),
  sizeUsd: nullableFiniteNumberSchema,
  status: z.string(),
  createdAt: isoTimestampSchema.nullable(),
  filledSizeUsd: nullableFiniteNumberSchema,
  averageFillPrice: nullableFiniteNumberSchema,
  statusReason: z.string().nullable(),
});

export type OrderCheckOrder = z.infer<typeof orderCheckOrderSchema>;

const orderCheckSchema = z.object({
  checkedAt: isoTimestampSchema,
  liveOrders: z.array(orderCheckOrderSchema),
  recentOrders: z.array(orderCheckOrderSchema),
  positions: z.array(positionViewSchema),
});

export type OrderCheck = z.infer<typeof orderCheckSchema>;

/**
 * GET /v1/trading/order-check: live orders and history created since `sinceMilliseconds`, and the market's open
 * positions. Used after a submit whose outcome is unknown, before another submit is allowed.
 */
export async function fetchOrderCheck(
  symbol: string,
  profileIndex: number,
  sinceMilliseconds: number,
  signal?: AbortSignal,
): Promise<ChopApiResult<OrderCheck> | null> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return null;
  }
  const query = new URLSearchParams({
    wallet: authorization.wallet,
    profileIndex: String(profileIndex),
    symbol,
    since: String(Math.floor(sinceMilliseconds)),
  });
  const result = await requestChopApi({
    path: `/v1/trading/order-check?${query.toString()}`,
    bearerToken: authorization.jwt,
    responseSchema: orderCheckSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return markRejectedOnSessionFailure(result, authorization);
}

/* Orders ------------------------------------------------------------------------------------------------------ */

/** The order as the ticket describes it; chop-api adds the wallet check, the size, the builder code and Imperial's units. */
export type OrderInstruction =
  | {
      readonly kind: "open_market" | "open_limit";
      readonly profileIndex: number;
      readonly symbol: string;
      readonly slippageBps: number;
      readonly side: "long" | "short";
      readonly collateralUsd: string;
      readonly leverage: number;
      readonly marketPrice: string;
      readonly limitPrice: string | null;
      readonly quoteId: string | null;
    }
  | {
      readonly kind: "close_market";
      readonly profileIndex: number;
      readonly symbol: string;
      readonly slippageBps: number;
      readonly positionId: string;
      readonly marketPrice: string;
    }
  | {
      readonly kind: "take_profit" | "stop_loss";
      readonly profileIndex: number;
      readonly symbol: string;
      readonly slippageBps: number;
      readonly positionId: string;
      readonly triggerPrice: string;
    };

/** The JSON body chop-api's order routes accept (apps/chop-api/src/trading/order-request.ts). */
function toOrderBody(
  instruction: OrderInstruction,
  wallet: string,
  clientOrderId: string,
): Record<string, unknown> {
  const common = {
    wallet,
    profileIndex: instruction.profileIndex,
    symbol: instruction.symbol,
    clientOrderId,
    slippageBps: instruction.slippageBps,
  };
  switch (instruction.kind) {
    case "open_market":
    case "open_limit":
      return {
        ...common,
        kind: instruction.kind,
        side: instruction.side,
        collateralUsd: instruction.collateralUsd,
        leverage: instruction.leverage,
        marketPrice: instruction.marketPrice,
        ...(instruction.limitPrice === null ? {} : { limitPrice: instruction.limitPrice }),
        ...(instruction.quoteId === null ? {} : { quoteId: instruction.quoteId }),
      };
    case "close_market":
      return {
        ...common,
        kind: instruction.kind,
        positionId: instruction.positionId,
        marketPrice: instruction.marketPrice,
      };
    case "take_profit":
    case "stop_loss":
      return {
        ...common,
        kind: instruction.kind,
        positionId: instruction.positionId,
        triggerPrice: instruction.triggerPrice,
      };
  }
}

const refusalSchema = z.object({
  message: z.string().nullable(),
  code: z.string().nullable(),
  details: z.record(z.string(), z.unknown()).nullable(),
});

export type OrderRefusal = z.infer<typeof refusalSchema>;

const preflightSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), refusal: refusalSchema }),
]);

export type PreflightVerdict = z.infer<typeof preflightSchema>;

/**
 * POST /v1/trading/preflight: Imperial's verdict on the order without placing it. Nothing is placed by this call, so
 * no quoteId is sent and a failure here is safe to retry by the trader.
 */
export async function sendPreflight(
  instruction: OrderInstruction,
  signal?: AbortSignal,
): Promise<ChopApiResult<PreflightVerdict> | null> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return null;
  }
  // A preflight needs a well-formed id, but it is never remembered: only POST /v1/trading/orders claims ids.
  const body = toOrderBody(instruction, authorization.wallet, crypto.randomUUID());
  const result = await requestChopApi({
    method: "POST",
    path: "/v1/trading/preflight",
    body,
    bearerToken: authorization.jwt,
    responseSchema: preflightSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return markRejectedOnSessionFailure(result, authorization);
}

const closeFillSchema = z.object({
  asset: z.string(),
  side: z.string(),
  exitPrice: z.string(),
  sizeClosedUsd: z.string(),
  fullyClosed: z.boolean(),
});

const orderResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("accepted"),
    kind: z.enum(["open_market", "open_limit", "close_market", "take_profit", "stop_loss"]),
    symbol: z.string(),
    resting: z.boolean(),
    orderPda: z.string().nullable(),
    signature: z.string().nullable(),
    duplicate: z.boolean(),
    closeFill: closeFillSchema.nullable(),
    builderFeeBps: nullableFiniteNumberSchema,
    submittedAt: isoTimestampSchema,
  }),
  z.object({
    outcome: z.literal("refused"),
    refusal: refusalSchema,
    submittedAt: isoTimestampSchema,
  }),
  z.object({
    outcome: z.literal("unknown"),
    reason: z.enum(["timeout", "connection_lost", "imperial_unconfirmed", "imperial_error"]),
    message: z.string().nullable(),
    submittedAt: isoTimestampSchema,
  }),
]);

export type OrderResult = z.infer<typeof orderResultSchema>;

/** What the ticket learns from one press of Confirm. */
export type OrderSubmission =
  /** chop-api answered with Imperial's outcome (accepted, refused, or unknown on Imperial's side). */
  | { readonly kind: "answered"; readonly result: OrderResult }
  /** chop-api refused the request itself (invalid input, session, duplicate, in flight): nothing was placed. */
  | { readonly kind: "not_sent"; readonly failure: ChopApiFailure }
  /** No readable answer arrived: the order may or may not exist. The ticket must check before another submit. */
  | { readonly kind: "unknown"; readonly failure: ChopApiFailure }
  /** No session: nothing was sent. */
  | { readonly kind: "signed_out" };

/**
 * A chop-api error body (a known code, not the generic HTTP_<status> stand-in) is chop-api's own refusal, sent before
 * or instead of Imperial's call, so nothing was placed. Anything else (no answer, an unreadable answer, a hosting
 * proxy's error page) leaves the outcome unknown.
 */
function isDefinitiveRefusal(failure: ChopApiFailure): boolean {
  return failure.kind === "http" && !failure.code.startsWith("HTTP_");
}

/**
 * POST /v1/trading/orders, sent exactly once with `clientOrderId`. Never retried here or by any caller: a retry could
 * open a second position (passdown 2.4 b, "Never auto-retry a POST /mobile/orders").
 */
export async function submitOrder(
  instruction: OrderInstruction,
  clientOrderId: string,
): Promise<OrderSubmission> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return { kind: "signed_out" };
  }
  // No AbortSignal: once sent, the request is left to finish so its answer is not lost.
  const result = markRejectedOnSessionFailure(
    await requestChopApi({
      method: "POST",
      path: "/v1/trading/orders",
      body: toOrderBody(instruction, authorization.wallet, clientOrderId),
      bearerToken: authorization.jwt,
      responseSchema: orderResultSchema,
    }),
    authorization,
  );
  if (result.ok) {
    return { kind: "answered", result: result.data };
  }
  return isDefinitiveRefusal(result.failure)
    ? { kind: "not_sent", failure: result.failure }
    : { kind: "unknown", failure: result.failure };
}
