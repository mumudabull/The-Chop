// File: apps/chop-api/src/routes/trading.ts
// Purpose: the order ticket's routes (T6). GET /v1/trading/config says whether the builder fee is active and gives
// the ticket's defaults; GET /v1/trading/preview prices a draft (Imperial quote, fees split into Imperial's and The
// Chop's, liquidation preview, open availability); POST /v1/trading/preflight asks Imperial whether an order would
// be accepted; POST /v1/trading/orders places it exactly once; GET /v1/trading/account and
// GET /v1/trading/order-check read the profile, positions, live orders and recent history, which the ticket uses for
// TP/SL and close and to find out what an order with an unknown outcome did. Every route forwards the trader's JWT
// for one Imperial call and keeps nothing. Imperial's refusal messages are passed through verbatim.

import {
  isImperialApiError,
  type ImperialAuthorization,
  type ImperialFailure,
  type ValidatedLiveOrder,
  type ValidatedMobileOrderResponse,
  type ValidatedOpenPosition,
  type ValidatedOrderHistoryRow,
} from "@the-chop/imperial-client";
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { readBearerToken } from "../auth/bearer-token.js";
import {
  IMPERIAL_UNAVAILABLE_REPLY,
  replyForTransportFailure,
  type FailureReply,
} from "../auth/imperial-failure-reply.js";
import { decodeWalletPublicKey } from "../auth/sign-in-message.js";
import type { TradingConfig } from "../config/env.js";
import type { MarketDataService, MarketView } from "../market-data/market-data-service.js";
import type { ErrorResponse } from "../server.js";
import type {
  ActiveBuilderCode,
  BuilderFeeInactiveReason,
  BuilderFeeVerifier,
} from "../trading/builder-fee-status.js";
import {
  computeFeeBreakdown,
  liquidationDistancePercent,
  positionSizeUsd,
  type FeeBreakdown,
} from "../trading/fee-math.js";
import {
  OrderRequestError,
  buildCloseOrderRequest,
  buildOpenOrderRequest,
  buildTriggerOrderRequest,
  isPositionOrderBody,
  orderBodySchema,
  type ImperialOrderRequest,
  type OrderBody,
} from "../trading/order-request.js";
import { decimalTextToNumber, isDecimalText } from "../trading/order-units.js";
import type { OrderSubmissionGuard } from "../trading/submission-guard.js";
import type { TradingGateway } from "../trading/trading-gateway.js";

export interface TradingRoutesOptions {
  readonly gateway: TradingGateway;
  readonly marketData: MarketDataService;
  readonly builderFee: BuilderFeeVerifier;
  readonly guard: OrderSubmissionGuard;
  readonly config: TradingConfig;
  readonly now: () => number;
}

/* Response contracts ----------------------------------------------------------------------------------------- */

/** Builder fee as the ticket shows it. The code itself is never included. */
export type BuilderFeeView =
  | { readonly status: "active"; readonly feeBps: number }
  | { readonly status: "inactive"; readonly reason: BuilderFeeInactiveReason };

/** GET /v1/trading/config */
export interface TradingConfigResponse {
  readonly builderFee: BuilderFeeView;
  readonly defaults: {
    readonly leverageCap: number;
    readonly slippageBps: number;
  };
}

/** GET /v1/trading/preview */
export interface TradePreviewResponse {
  readonly symbol: string;
  readonly side: "long" | "short";
  readonly orderType: "market" | "limit";
  readonly collateralUsd: number;
  readonly leverage: number;
  readonly notionalUsd: number;
  readonly quote: {
    readonly quoteId: string;
    /** Unix milliseconds, Imperial's clock. */
    readonly servedAt: number;
    readonly expiresAt: number;
    readonly markPrice: number;
    /** The quote's estimated fill price for a market order; the limit price for a limit order. */
    readonly estimatedEntryPrice: number;
    /** Book slippage at this size, bps of notional (excludes fees). */
    readonly priceImpactBps: number;
    readonly bookAgeMilliseconds: number;
  };
  readonly fees: FeeBreakdown & { readonly builderFee: BuilderFeeView };
  readonly liquidation:
    | {
        readonly available: true;
        readonly price: number | null;
        readonly entryPrice: number | null;
        /** Percent the price can move against the position before liquidation. */
        readonly distancePercent: number | null;
        /** The collateral this order commits; all of it is lost at liquidation on an isolated seat. */
        readonly collateralAtRiskUsd: number;
        readonly seat: string | null;
      }
    | { readonly available: false; readonly reason: "not_projectable" | "preview_failed" };
  readonly availability:
    | { readonly checked: true; readonly available: boolean; readonly reason: string | null }
    | { readonly checked: false };
}

/** An open position as the ticket reads it. Numbers are USD; null means Imperial did not report it. */
export interface PositionView {
  readonly id: string;
  readonly symbol: string;
  readonly side: "long" | "short" | "unknown";
  readonly profileIndex: number | null;
  readonly sizeUsd: number | null;
  readonly entryPrice: number | null;
  readonly markPrice: number | null;
  readonly liquidationPrice: number | null;
  readonly collateralUsd: number | null;
  readonly openedAt: string | null;
  readonly lastActionAt: string | null;
}

/** GET /v1/trading/account */
export interface TradingAccountResponse {
  readonly profile: {
    readonly profileIndex: number;
    readonly marginMode: "isolated" | "cross" | "unknown";
    readonly positionMode: "one_way" | "hedge" | "unknown";
  };
  /**
   * How an isolated open is funded beyond the profile's idle USDC: the cross-margin account's Armada balance that
   * Imperial draws first (`drawableUsd`). Null when Imperial could not read it, which the ticket treats as unknown.
   */
  readonly openFunding: { readonly armadaDrawableUsd: number | null };
  readonly positions: readonly PositionView[];
}

/** Imperial's refusal, verbatim. `message` is null only when Imperial sent no text at all. */
export interface RefusalView {
  readonly message: string | null;
  readonly code: string | null;
  readonly details: Readonly<Record<string, unknown>> | null;
}

/** POST /v1/trading/preflight */
export type PreflightResponse =
  { readonly ok: true } | { readonly ok: false; readonly refusal: RefusalView };

/** POST /v1/trading/orders. Every outcome is HTTP 200; transport and input problems use the error shape. */
export type OrderResultResponse =
  | {
      readonly outcome: "accepted";
      readonly kind: OrderBody["kind"];
      readonly symbol: string;
      /** True for orders that rest until triggered (limit, take profit, stop loss). */
      readonly resting: boolean;
      readonly orderPda: string | null;
      readonly signature: string | null;
      /** Imperial said an identical order already exists; nothing new was placed. */
      readonly duplicate: boolean;
      readonly closeFill: ValidatedMobileOrderResponse["closeFill"];
      readonly builderFeeBps: number | null;
      readonly submittedAt: string;
    }
  | { readonly outcome: "refused"; readonly refusal: RefusalView; readonly submittedAt: string }
  | {
      readonly outcome: "unknown";
      /** Why the outcome is not known. The ticket must check before allowing another submit. */
      readonly reason: "timeout" | "connection_lost" | "imperial_unconfirmed" | "imperial_error";
      readonly message: string | null;
      readonly submittedAt: string;
    };

export interface OrderCheckOrderView {
  readonly orderPda: string;
  readonly side: string;
  readonly orderType: string;
  readonly action: string;
  readonly sizeUsd: number | null;
  readonly status: string;
  readonly createdAt: string | null;
  readonly filledSizeUsd: number | null;
  readonly averageFillPrice: number | null;
  readonly statusReason: string | null;
}

/** GET /v1/trading/order-check */
export interface OrderCheckResponse {
  readonly checkedAt: string;
  readonly liveOrders: readonly OrderCheckOrderView[];
  readonly recentOrders: readonly OrderCheckOrderView[];
  readonly positions: readonly PositionView[];
}

/* Helpers --------------------------------------------------------------------------------------------------- */

const NO_STORE_HEADERS = { "cache-control": "no-store", pragma: "no-cache" } as const;

const SESSION_INVALID_REPLY: FailureReply = {
  statusCode: 401,
  code: "SESSION_INVALID",
  message: "Your session is no longer valid. Sign the message again to continue.",
};

const MISSING_SESSION_REPLY: FailureReply = {
  statusCode: 401,
  code: "MISSING_SESSION",
  message: "Send the session as an Authorization Bearer token.",
};

/** Opens on a profile whose margin mode is not isolated (cross, or unreadable) are refused before Imperial. */
const ISOLATED_MARGIN_REQUIRED_REPLY: FailureReply = {
  statusCode: 422,
  code: "ISOLATED_MARGIN_REQUIRED",
  message:
    "The Chop opens positions on isolated margin profiles only for now. This profile uses cross margin, or its margin mode could not be read.",
};

/** Message used when Imperial refused something without any text of its own. */
const NO_IMPERIAL_TEXT = null;

function sendFailure(reply: FastifyReply, failure: FailureReply): FastifyReply {
  if (failure.retryAfterSeconds !== undefined) {
    void reply.header("retry-after", String(failure.retryAfterSeconds));
  }
  const body: ErrorResponse = { error: { code: failure.code, message: failure.message } };
  return reply.code(failure.statusCode).headers(NO_STORE_HEADERS).send(body);
}

function sendOk(reply: FastifyReply, body: unknown): FastifyReply {
  return reply.code(200).headers(NO_STORE_HEADERS).send(body);
}

/** The JWT from the header and the wallet it is claimed for, or the reply that refuses the request. */
function readAuthorization(
  request: FastifyRequest,
  wallet: string,
):
  | { readonly ok: true; readonly authorization: ImperialAuthorization }
  | { readonly ok: false; readonly failure: FailureReply } {
  const jwt = readBearerToken(request.headers.authorization);
  if (jwt === null) {
    return { ok: false, failure: MISSING_SESSION_REPLY };
  }
  if (decodeWalletPublicKey(wallet) === null) {
    return {
      ok: false,
      failure: {
        statusCode: 400,
        code: "INVALID_WALLET",
        message: "The wallet address is not a Solana public key.",
      },
    };
  }
  return { ok: true, authorization: { jwt, wallet } };
}

function builderFeeView(
  builder: ActiveBuilderCode | null,
  verifier: BuilderFeeVerifier,
): BuilderFeeView {
  if (builder !== null) {
    return { status: "active", feeBps: builder.feeBps };
  }
  const state = verifier.getState();
  // getActiveCode returned null, so the state is inactive unless it changed between the two reads.
  return state.status === "inactive"
    ? { status: "inactive", reason: state.reason }
    : { status: "inactive", reason: "verifying" };
}

/** Looks up a listed market, or the reply that explains why it cannot be traded from here. */
function findMarket(
  marketData: MarketDataService,
  symbol: string,
):
  | { readonly ok: true; readonly market: MarketView }
  | { readonly ok: false; readonly failure: FailureReply } {
  if (marketData.isListed(symbol) === null) {
    return {
      ok: false,
      failure: {
        statusCode: 503,
        code: "MARKET_DATA_UNAVAILABLE",
        message: "Market data is loading. Try again in a moment.",
        retryAfterSeconds: 2,
      },
    };
  }
  const market = marketData.getMarketView(symbol);
  if (market === null) {
    return {
      ok: false,
      failure: {
        statusCode: 404,
        code: "MARKET_NOT_FOUND",
        message: `${symbol} is not listed on Imperial.`,
      },
    };
  }
  return { ok: true, market };
}

/**
 * Maps a failed read (quote, preview, account) to a reply. Imperial's own text is passed through when it explains
 * a refusal; transport problems get chop-api's generic wording.
 */
function replyForReadFailure(failure: ImperialFailure, refusedCode: string): FailureReply {
  if (failure.kind === "unauthorized") {
    return SESSION_INVALID_REPLY;
  }
  const transportReply = replyForTransportFailure(failure);
  if (transportReply !== null) {
    return transportReply;
  }
  // validation, not_found and imperial_refusal all carry Imperial's verdict on this exact request.
  const imperialMessage =
    failure.kind === "validation" ||
    failure.kind === "not_found" ||
    failure.kind === "imperial_refusal"
      ? failure.imperialMessage
      : null;
  return {
    statusCode: 422,
    code: refusedCode,
    message: imperialMessage ?? "Imperial did not accept these values.",
  };
}

function toRefusalView(failure: ImperialFailure): RefusalView {
  switch (failure.kind) {
    case "imperial_refusal":
      return {
        message: failure.imperialMessage,
        code: failure.errorCode,
        details: failure.errorDetails,
      };
    case "validation":
    case "not_found":
      return { message: failure.imperialMessage, code: null, details: null };
    case "network":
    case "timeout":
    case "aborted":
    case "rate_limited":
    case "unauthorized":
    case "server":
    case "invalid_response":
      return { message: NO_IMPERIAL_TEXT, code: null, details: null };
  }
}

/** Parses Imperial's decimal text ("47959.5") into a number, or null when absent or unreadable. */
function readDecimal(text: string | null): number | null {
  if (text === null) {
    return null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * Imperial's account reads give times as Unix integers without naming the unit. [Assumption] Values above 1e12 are
 * milliseconds and the rest seconds; both readings agree for any time after 2001.
 */
function unixToIso(value: number | null): string | null {
  if (value === null || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return new Date(value > 1e12 ? value : value * 1000).toISOString();
}

function unixToMilliseconds(value: number): number {
  return value > 1e12 ? value : value * 1000;
}

function toPositionView(position: ValidatedOpenPosition): PositionView {
  return {
    id: position.id,
    symbol: position.asset,
    side: position.side === "long" || position.side === "short" ? position.side : "unknown",
    profileIndex: position.profileIndex,
    sizeUsd: readDecimal(position.sizeUsd),
    entryPrice: readDecimal(position.entryPrice),
    markPrice: readDecimal(position.markPrice),
    liquidationPrice: readDecimal(position.liquidationPrice),
    collateralUsd: readDecimal(position.collateralUsd),
    openedAt: unixToIso(position.openedAt),
    lastActionAt: unixToIso(position.lastActionAt),
  };
}

function toOrderView(order: ValidatedLiveOrder | ValidatedOrderHistoryRow): OrderCheckOrderView {
  const isHistoryRow = "displayStatus" in order;
  return {
    orderPda: order.orderPda,
    side: order.side,
    orderType: order.orderType,
    action: order.action,
    sizeUsd: readDecimal(order.sizeUsd),
    status: isHistoryRow ? order.displayStatus : order.status,
    createdAt: unixToIso(order.createdAt),
    filledSizeUsd: isHistoryRow ? readDecimal(order.filledSizeUsd) : null,
    averageFillPrice: isHistoryRow ? readDecimal(order.avgFillPrice) : null,
    statusReason: isHistoryRow ? order.statusReason : null,
  };
}

/** Positions on one market in one profile. Rows without a profile index are kept: Imperial did not say. */
function positionsFor(
  positions: readonly ValidatedOpenPosition[],
  symbol: string,
  profileIndex: number,
): ValidatedOpenPosition[] {
  return positions.filter(
    (position) =>
      position.asset.toUpperCase() === symbol &&
      (position.profileIndex === null || position.profileIndex === profileIndex),
  );
}

function marginModeView(raw: string | undefined): TradingAccountResponse["profile"]["marginMode"] {
  if (raw === "isolated") {
    return "isolated";
  }
  // Spec: "unified" means cross.
  if (raw === "unified") {
    return "cross";
  }
  return "unknown";
}

function positionModeView(
  raw: string | undefined,
): TradingAccountResponse["profile"]["positionMode"] {
  return raw === "one_way" || raw === "hedge" ? raw : "unknown";
}

/* Query schemas --------------------------------------------------------------------------------------------- */

const symbolSchema = z
  .string()
  .regex(/^[A-Za-z0-9]{1,32}$/)
  .transform((symbol) => symbol.toUpperCase());
const profileIndexSchema = z.coerce.number().int().min(0).max(5);
const walletQuerySchema = z.string().max(64);

const decimalQuerySchema = z
  .string()
  .max(32)
  .refine((text) => isDecimalText(text) && Number(text) > 0, {
    error: "must be a positive decimal",
  });

const previewQuerySchema = z
  .object({
    wallet: walletQuerySchema,
    profileIndex: profileIndexSchema,
    symbol: symbolSchema,
    side: z.enum(["long", "short"]),
    orderType: z.enum(["market", "limit"]),
    collateralUsd: decimalQuerySchema,
    leverage: z.coerce.number().min(1).max(1_000),
    limitPrice: decimalQuerySchema.optional(),
  })
  .strict()
  .refine((query) => query.orderType === "market" || query.limitPrice !== undefined, {
    error: "a limit preview needs limitPrice",
    path: ["limitPrice"],
  });

const accountQuerySchema = z
  .object({
    wallet: walletQuerySchema,
    profileIndex: profileIndexSchema,
    symbol: symbolSchema,
  })
  .strict();

const orderCheckQuerySchema = z
  .object({
    wallet: walletQuerySchema,
    profileIndex: profileIndexSchema,
    symbol: symbolSchema,
    /** Unix milliseconds of the submit being checked. */
    since: z.coerce.number().int().positive(),
  })
  .strict();

/** How far before the submit time the check looks, to absorb clock differences between Imperial and chop-api. */
const ORDER_CHECK_CLOCK_ALLOWANCE_MILLISECONDS = 30_000;

/** A Zod problem summary safe to echo: field paths and messages only, never the submitted values. */
function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
    .join("; ");
}

/* Routes ---------------------------------------------------------------------------------------------------- */

export const tradingRoutes: FastifyPluginCallback<TradingRoutesOptions> = (app, options, done) => {
  const { gateway, marketData, builderFee, guard, config, now } = options;

  app.get("/v1/trading/config", (_request, reply) => {
    const body: TradingConfigResponse = {
      builderFee: builderFeeView(builderFee.getActiveCode(), builderFee),
      defaults: {
        leverageCap: config.defaultLeverageCap,
        slippageBps: config.defaultSlippageBps,
      },
    };
    return sendOk(reply, body);
  });

  app.get("/v1/trading/preview", async (request, reply) => {
    const parsed = previewQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return sendFailure(reply, {
        statusCode: 400,
        code: "INVALID_PREVIEW",
        message: describeIssues(parsed.error),
      });
    }
    const query = parsed.data;
    const auth = readAuthorization(request, query.wallet);
    if (!auth.ok) {
      return sendFailure(reply, auth.failure);
    }
    const found = findMarket(marketData, query.symbol);
    if (!found.ok) {
      return sendFailure(reply, found.failure);
    }
    const { market } = found;
    if (query.leverage > market.maxLeverage) {
      return sendFailure(reply, {
        statusCode: 400,
        code: "LEVERAGE_ABOVE_MARKET_MAX",
        message: `Leverage can't exceed ${String(Number(market.maxLeverage.toFixed(2)))}x for ${market.symbol}.`,
      });
    }

    const collateralUsd = decimalTextToNumber(query.collateralUsd);
    const notionalUsd = positionSizeUsd(collateralUsd, query.leverage);
    const limitPrice =
      query.limitPrice === undefined ? null : decimalTextToNumber(query.limitPrice);
    // One read of the verdict for the whole preview, so the rate shown and the code in the liquidation projection
    // agree, and both match what POST /v1/trading/orders would attach right now.
    const builder = builderFee.getActiveCode();

    let quote;
    let availability: TradePreviewResponse["availability"];
    try {
      const [servedQuote, openAvailability] = await Promise.all([
        gateway.quote(auth.authorization, {
          symbol: market.symbol,
          side: query.side,
          notionalUsd,
          profileIndex: query.profileIndex,
          orderType: query.orderType === "limit" ? 1 : 0,
        }),
        gateway
          .openAvailability(auth.authorization, {
            symbol: market.symbol,
            side: query.side,
            notionalUsd,
            leverage: query.leverage,
          })
          .catch((error: unknown) => {
            // Availability is advisory; a failed read leaves it unchecked rather than failing the preview.
            if (isImperialApiError(error) && error.failure.kind !== "unauthorized") {
              request.log.info({ kind: error.failure.kind }, "open availability read failed");
              return null;
            }
            throw error;
          }),
      ]);
      quote = servedQuote;
      availability =
        openAvailability === null
          ? { checked: false }
          : {
              checked: true,
              available: openAvailability.available,
              reason: openAvailability.reason,
            };
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      request.log.info({ kind: error.failure.kind }, "quote failed");
      return sendFailure(reply, replyForReadFailure(error.failure, "QUOTE_REFUSED"));
    }

    const estimatedEntryPrice = limitPrice ?? quote.quote.quotePrice;
    let liquidation: TradePreviewResponse["liquidation"];
    try {
      const projection = await gateway.liquidationPreview(auth.authorization, {
        symbol: market.symbol,
        side: query.side,
        sizeUsd: notionalUsd,
        collateralUsd,
        profileIndex: query.profileIndex,
        marketPrice: limitPrice === null ? quote.quote.quotePrice : null,
        limitPrice,
        builderCode: builder?.code ?? null,
      });
      if (projection.available) {
        const entryPrice = projection.entryPrice ?? estimatedEntryPrice;
        liquidation = {
          available: true,
          price: projection.projectedLiquidationPrice,
          entryPrice,
          distancePercent:
            projection.projectedLiquidationPrice === null
              ? null
              : liquidationDistancePercent(
                  query.side,
                  entryPrice,
                  projection.projectedLiquidationPrice,
                ),
          collateralAtRiskUsd: collateralUsd,
          seat: projection.seat,
        };
      } else {
        liquidation = { available: false, reason: "not_projectable" };
      }
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      if (error.failure.kind === "unauthorized") {
        return sendFailure(reply, SESSION_INVALID_REPLY);
      }
      request.log.info({ kind: error.failure.kind }, "liquidation preview failed");
      liquidation = { available: false, reason: "preview_failed" };
    }

    const fees = computeFeeBreakdown({
      notionalUsd,
      imperialFeeBps: quote.quote.feeBps,
      builderFeeBps: builder?.feeBps ?? null,
    });
    const body: TradePreviewResponse = {
      symbol: market.symbol,
      side: query.side,
      orderType: query.orderType,
      collateralUsd,
      leverage: query.leverage,
      notionalUsd,
      quote: {
        quoteId: quote.quoteId,
        servedAt: quote.servedAtMs,
        expiresAt: quote.expiresAtMs,
        markPrice: quote.quote.mark,
        estimatedEntryPrice,
        priceImpactBps: quote.quote.chargedHedgeCostBps,
        bookAgeMilliseconds: quote.quote.bookAgeMs,
      },
      fees: { ...fees, builderFee: builderFeeView(builder, builderFee) },
      liquidation,
      availability,
    };
    return sendOk(reply, body);
  });

  /**
   * The Armada balance an isolated open draws from. A failed read is not fatal to the account view: it comes back
   * as null (unknown), and the ticket then counts idle profile USDC only, which can only understate what is available.
   */
  async function readArmadaDrawableUsd(
    request: FastifyRequest,
    authorization: ImperialAuthorization,
    profileIndex: number,
  ): Promise<number | null> {
    try {
      const funding = await gateway.armadaOpenFunding(authorization, profileIndex);
      return funding.drawableUsd;
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      request.log.info({ kind: error.failure.kind }, "armada margin read failed");
      return null;
    }
  }

  app.get("/v1/trading/account", async (request, reply) => {
    const parsed = accountQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return sendFailure(reply, {
        statusCode: 400,
        code: "INVALID_QUERY",
        message: describeIssues(parsed.error),
      });
    }
    const query = parsed.data;
    const auth = readAuthorization(request, query.wallet);
    if (!auth.ok) {
      return sendFailure(reply, auth.failure);
    }
    try {
      const [profiles, positions, armadaDrawableUsd] = await Promise.all([
        gateway.profiles(auth.authorization),
        gateway.positions(auth.authorization),
        readArmadaDrawableUsd(request, auth.authorization, query.profileIndex),
      ]);
      const profile = profiles.profiles.find((entry) => entry.profileIndex === query.profileIndex);
      const body: TradingAccountResponse = {
        profile: {
          profileIndex: query.profileIndex,
          marginMode: marginModeView(profile?.marginMode),
          positionMode: positionModeView(profile?.positionMode),
        },
        openFunding: { armadaDrawableUsd },
        positions: positionsFor(positions.dataList, query.symbol, query.profileIndex).map(
          toPositionView,
        ),
      };
      return await sendOk(reply, body);
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      request.log.info({ kind: error.failure.kind }, "trading account read failed");
      return sendFailure(reply, replyForReadFailure(error.failure, "ACCOUNT_READ_REFUSED"));
    }
  });

  app.get("/v1/trading/order-check", async (request, reply) => {
    const parsed = orderCheckQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return sendFailure(reply, {
        statusCode: 400,
        code: "INVALID_QUERY",
        message: describeIssues(parsed.error),
      });
    }
    const query = parsed.data;
    const auth = readAuthorization(request, query.wallet);
    if (!auth.ok) {
      return sendFailure(reply, auth.failure);
    }
    const sinceMilliseconds = query.since - ORDER_CHECK_CLOCK_ALLOWANCE_MILLISECONDS;
    try {
      const [liveOrders, history, positions] = await Promise.all([
        gateway.liveOrders(auth.authorization),
        gateway.orderHistorySince(auth.authorization, query.profileIndex, sinceMilliseconds / 1000),
        gateway.positions(auth.authorization),
      ]);
      const isRecent = (createdAt: number): boolean =>
        unixToMilliseconds(createdAt) >= sinceMilliseconds;
      const body: OrderCheckResponse = {
        checkedAt: new Date(now()).toISOString(),
        liveOrders: liveOrders.passthroughOrders
          .filter((order) => order.profileIndex === query.profileIndex && isRecent(order.createdAt))
          .map(toOrderView),
        recentOrders: history.orders
          .filter((order) => order.profileIndex === query.profileIndex && isRecent(order.createdAt))
          .map(toOrderView),
        positions: positionsFor(positions.dataList, query.symbol, query.profileIndex).map(
          toPositionView,
        ),
      };
      return await sendOk(reply, body);
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      request.log.info({ kind: error.failure.kind }, "order check read failed");
      return sendFailure(reply, replyForReadFailure(error.failure, "ACCOUNT_READ_REFUSED"));
    }
  });

  /**
   * Validates the body, checks it against the market, and builds Imperial's request. Position orders (close, TP,
   * SL) read the position from Imperial first, so its side and seat come from Imperial, not from the browser.
   */
  async function prepareOrder(
    request: FastifyRequest,
    authorization: ImperialAuthorization,
    body: OrderBody,
    market: MarketView,
    builder: ActiveBuilderCode | null,
    options: { readonly includeQuoteId: boolean },
  ): Promise<
    | { readonly ok: true; readonly order: ImperialOrderRequest }
    | { readonly ok: false; readonly failure: FailureReply }
  > {
    try {
      if (!isPositionOrderBody(body)) {
        // Opens are built for isolated margin only. A cross (unified) profile needs the Cross leverage setting
        // (`crossLeverage`, `crossLeverageSeen`) and seat netting in the liquidation preview, which T6 does not send,
        // so Imperial could margin the order at a leverage other than the one the trader chose. Refuse instead.
        const profiles = await gateway.profiles(authorization);
        const profile = profiles.profiles.find((entry) => entry.profileIndex === body.profileIndex);
        if (marginModeView(profile?.marginMode) !== "isolated") {
          return { ok: false, failure: ISOLATED_MARGIN_REQUIRED_REPLY };
        }
        return { ok: true, order: buildOpenOrderRequest(body, market, builder, options) };
      }
      const positions = await gateway.positions(authorization);
      const position = positionsFor(positions.dataList, market.symbol, body.profileIndex).find(
        (candidate) => candidate.id === body.positionId,
      );
      if (position === undefined) {
        return {
          ok: false,
          failure: {
            statusCode: 404,
            code: "POSITION_NOT_FOUND",
            message: `No open ${market.symbol} position with that id in profile ${String(body.profileIndex)}. It may have closed.`,
          },
        };
      }
      const order =
        body.kind === "close_market"
          ? buildCloseOrderRequest(body, position, builder)
          : buildTriggerOrderRequest(body, position, market, builder);
      return { ok: true, order };
    } catch (error: unknown) {
      if (error instanceof OrderRequestError) {
        return {
          ok: false,
          failure: { statusCode: 400, code: error.code, message: error.message },
        };
      }
      if (isImperialApiError(error)) {
        request.log.info({ kind: error.failure.kind }, "position read before an order failed");
        return { ok: false, failure: replyForReadFailure(error.failure, "ACCOUNT_READ_REFUSED") };
      }
      throw error;
    }
  }

  /** Shared start of preflight and order: body, session, market. */
  function readOrderRequest(request: FastifyRequest):
    | {
        readonly ok: true;
        readonly body: OrderBody;
        readonly authorization: ImperialAuthorization;
        readonly market: MarketView;
      }
    | { readonly ok: false; readonly failure: FailureReply } {
    const jwt = readBearerToken(request.headers.authorization);
    if (jwt === null) {
      return { ok: false, failure: MISSING_SESSION_REPLY };
    }
    const parsed = orderBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return {
        ok: false,
        failure: { statusCode: 400, code: "INVALID_ORDER", message: describeIssues(parsed.error) },
      };
    }
    const body = parsed.data;
    const found = findMarket(marketData, body.symbol);
    if (!found.ok) {
      return found;
    }
    return { ok: true, body, authorization: { jwt, wallet: body.wallet }, market: found.market };
  }

  app.post("/v1/trading/preflight", async (request, reply) => {
    const read = readOrderRequest(request);
    if (!read.ok) {
      return sendFailure(reply, read.failure);
    }
    const prepared = await prepareOrder(
      request,
      read.authorization,
      read.body,
      read.market,
      builderFee.getActiveCode(),
      { includeQuoteId: false },
    );
    if (!prepared.ok) {
      return sendFailure(reply, prepared.failure);
    }
    try {
      const verdict = await gateway.preflight(read.authorization, prepared.order);
      const body: PreflightResponse = verdict.ok
        ? { ok: true }
        : {
            ok: false,
            refusal: { message: verdict.error, code: verdict.errorCode, details: null },
          };
      return await sendOk(reply, body);
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      const { failure } = error;
      if (failure.kind === "unauthorized") {
        return sendFailure(reply, SESSION_INVALID_REPLY);
      }
      const transportReply = replyForTransportFailure(failure);
      if (transportReply !== null) {
        request.log.info({ kind: failure.kind }, "preflight failed");
        return sendFailure(reply, transportReply);
      }
      // A 4xx verdict on the request itself: Imperial's text, verbatim.
      const body: PreflightResponse = { ok: false, refusal: toRefusalView(failure) };
      return sendOk(reply, body);
    }
  });

  app.post("/v1/trading/orders", async (request, reply) => {
    const read = readOrderRequest(request);
    if (!read.ok) {
      return sendFailure(reply, read.failure);
    }
    const { body, authorization, market } = read;

    const claim = guard.begin(body.wallet, body.profileIndex, body.clientOrderId);
    if (claim.status === "duplicate") {
      return sendFailure(reply, {
        statusCode: 409,
        code: "DUPLICATE_SUBMISSION",
        message:
          "This order was already sent. Check your positions and orders before sending another.",
      });
    }
    if (claim.status === "in_flight") {
      return sendFailure(reply, {
        statusCode: 409,
        code: "ORDER_IN_FLIGHT",
        message:
          "Another order from this profile is still with Imperial. Wait for its result first.",
      });
    }

    try {
      // Read once: the same verdict decides the code on the order and the rate reported back.
      const builder = builderFee.getActiveCode();
      const prepared = await prepareOrder(request, authorization, body, market, builder, {
        includeQuoteId: true,
      });
      if (!prepared.ok) {
        return await sendFailure(reply, prepared.failure);
      }

      const submittedAt = new Date(now()).toISOString();
      let result: OrderResultResponse;
      try {
        const answer = await gateway.placeOrder(authorization, prepared.order);
        result = {
          outcome: "accepted",
          kind: body.kind,
          symbol: market.symbol,
          resting: body.kind !== "open_market" && body.kind !== "close_market",
          orderPda: answer.orderPda,
          signature: answer.signature,
          duplicate: answer.submissionOutcome === "duplicate",
          closeFill: answer.closeFill,
          builderFeeBps: builder?.feeBps ?? null,
          submittedAt,
        };
      } catch (error: unknown) {
        if (!isImperialApiError(error)) {
          throw error;
        }
        const { failure } = error;
        request.log.info(
          {
            kind: failure.kind,
            errorCode: failure.kind === "imperial_refusal" ? failure.errorCode : null,
          },
          "order not accepted",
        );
        switch (failure.kind) {
          case "unauthorized":
            // Imperial checks the JWT before anything else, so nothing was placed.
            return await sendFailure(reply, SESSION_INVALID_REPLY);
          case "rate_limited":
            // A 429 (Imperial's or the client's own bucket) means the order was not taken.
            return await sendFailure(
              reply,
              replyForTransportFailure(failure) ?? IMPERIAL_UNAVAILABLE_REPLY,
            );
          case "imperial_refusal":
            result = failure.mayHaveExecuted
              ? {
                  outcome: "unknown",
                  reason: "imperial_unconfirmed",
                  message: failure.imperialMessage,
                  submittedAt,
                }
              : { outcome: "refused", refusal: toRefusalView(failure), submittedAt };
            break;
          case "validation":
          case "not_found":
            result = { outcome: "refused", refusal: toRefusalView(failure), submittedAt };
            break;
          case "timeout":
            result = { outcome: "unknown", reason: "timeout", message: null, submittedAt };
            break;
          case "network":
          case "aborted":
            result = failure.outcomeUnknown
              ? { outcome: "unknown", reason: "connection_lost", message: null, submittedAt }
              : { outcome: "refused", refusal: toRefusalView(failure), submittedAt };
            break;
          case "server":
          case "invalid_response":
            // Imperial reserves 5xx for failures that "aren't fully recoverable", and an unreadable 200 may still be
            // an accepted order: either way the order may exist, so it is checked, never re-sent.
            result = {
              outcome: "unknown",
              reason: "imperial_error",
              message: failure.kind === "server" ? failure.imperialMessage : null,
              submittedAt,
            };
            break;
        }
      }
      return await sendOk(reply, result);
    } finally {
      claim.release();
    }
  });

  done();
};
