// File: apps/chop-api/src/trading/trading-gateway.ts
// Purpose: every Imperial call the order ticket makes, typed and validated in one place: quote, liquidation
// preview, open availability, preflight, order placement, and the account reads (profiles, the cross-margin
// account's open funding, positions, live orders, order history). Each call carries the trader's JWT so Imperial meters it per wallet, not
// against chop-api's shared server IP. The JWT is passed through for one call and never kept. POST calls are never
// retried (ImperialClient enforces that); the order POST gets its own, longer timeout.

import {
  armadaOpenFundingSchema,
  liquidationPreviewSchema,
  liveOrdersResponseSchema,
  mobileOrderResponseSchema,
  openAvailabilitySchema,
  orderHistoryResponseSchema,
  positionsResponseSchema,
  preflightResponseSchema,
  tradingProfilesResponseSchema,
  servedQuoteSchema,
  type ImperialAuthorization,
  type ImperialClient,
  type ValidatedArmadaOpenFunding,
  type ValidatedLiquidationPreview,
  type ValidatedLiveOrders,
  type ValidatedMobileOrderResponse,
  type ValidatedOpenAvailability,
  type ValidatedOrderHistory,
  type ValidatedPositions,
  type ValidatedPreflightResponse,
  type ValidatedProfiles,
  type ValidatedServedQuote,
} from "@the-chop/imperial-client";
import type { ImperialOrderRequest } from "./order-request.js";

export type TradingImperialClient = Pick<ImperialClient, "getValidated" | "postValidated">;

export interface QuoteRequest {
  readonly symbol: string;
  readonly side: "long" | "short";
  readonly notionalUsd: number;
  readonly profileIndex: number;
  /** 0 market, 1 limit (Imperial's orderType codes). */
  readonly orderType: 0 | 1;
}

export interface LiquidationPreviewRequest {
  readonly symbol: string;
  readonly side: "long" | "short";
  readonly sizeUsd: number;
  readonly collateralUsd: number;
  readonly profileIndex: number;
  /** USD price a market order will carry: the quote's estimated entry. Omitted for a limit, which uses limitPrice. */
  readonly marketPrice: number | null;
  readonly limitPrice: number | null;
  /** Passed so the projection counts the builder fee, which Imperial says lowers usable leverage slightly. */
  readonly builderCode: string | null;
}

/** Most rows read when checking what a just-submitted order did. */
const ORDER_HISTORY_CHECK_LIMIT = 50;

export class TradingGateway {
  constructor(
    private readonly client: TradingImperialClient,
    private readonly orderTimeoutMilliseconds: number,
  ) {}

  async quote(
    authorization: ImperialAuthorization,
    request: QuoteRequest,
    signal?: AbortSignal,
  ): Promise<ValidatedServedQuote> {
    const response = await this.client.getValidated("/api/v1/armada/quote", servedQuoteSchema, {
      query: {
        asset: request.symbol,
        side: request.side,
        notionalUsd: request.notionalUsd,
        wallet: authorization.wallet,
        profileIndex: request.profileIndex,
        orderType: request.orderType,
        requestedHedgeVenue: 0,
      },
      authorization,
      ...(signal === undefined ? {} : { signal }),
    });
    return response.data;
  }

  /**
   * [Assumption] For a new position chop-api passes the ticket's full margin as both `collateralUsd` and
   * `sentCollateralUsd`. The spec describes `collateralUsd` as what is left after the seat's free collateral comes
   * off the sent amount; a fresh isolated seat has none, and on a cross seat Imperial nets it as the order bot would.
   */
  async liquidationPreview(
    authorization: ImperialAuthorization,
    request: LiquidationPreviewRequest,
    signal?: AbortSignal,
  ): Promise<ValidatedLiquidationPreview> {
    const response = await this.client.getValidated(
      "/api/v1/armada/liquidation-preview",
      liquidationPreviewSchema,
      {
        query: {
          wallet: authorization.wallet,
          profileIndex: request.profileIndex,
          asset: request.symbol,
          side: request.side,
          sizeUsd: request.sizeUsd,
          collateralUsd: request.collateralUsd,
          sentCollateralUsd: request.collateralUsd,
          ...(request.marketPrice === null ? {} : { marketPrice: request.marketPrice }),
          ...(request.limitPrice === null ? {} : { limitPrice: request.limitPrice }),
          ...(request.builderCode === null ? {} : { builderCode: request.builderCode }),
        },
        authorization,
        ...(signal === undefined ? {} : { signal }),
      },
    );
    return response.data;
  }

  async openAvailability(
    authorization: ImperialAuthorization,
    request: {
      readonly symbol: string;
      readonly side: "long" | "short";
      readonly notionalUsd: number;
      readonly leverage: number;
    },
    signal?: AbortSignal,
  ): Promise<ValidatedOpenAvailability> {
    const response = await this.client.getValidated(
      "/api/v1/armada/open-availability",
      openAvailabilitySchema,
      {
        query: {
          asset: request.symbol,
          side: request.side,
          notionalUsd: request.notionalUsd,
          // Spec: collateral divided by notional (1 / leverage), so the check covers this leverage too.
          openingMargin: 1 / request.leverage,
        },
        authorization,
        ...(signal === undefined ? {} : { signal }),
      },
    );
    return response.data;
  }

  /** Runs Imperial's own validation on an order without placing it. Never carries a quoteId (one id, one order). */
  async preflight(
    authorization: ImperialAuthorization,
    order: ImperialOrderRequest,
  ): Promise<ValidatedPreflightResponse> {
    const response = await this.client.postValidated(
      "/api/v1/mobile/orders/preflight",
      preflightResponseSchema,
      { body: order, authorization },
    );
    return response.data;
  }

  /**
   * Places one order. Sent exactly once: ImperialClient never retries a POST, and a timeout or dropped connection
   * comes back as a failure with `outcomeUnknown: true`, which the route turns into "checking order status".
   */
  async placeOrder(
    authorization: ImperialAuthorization,
    order: ImperialOrderRequest,
  ): Promise<ValidatedMobileOrderResponse> {
    const response = await this.client.postValidated(
      "/api/v1/mobile/orders",
      mobileOrderResponseSchema,
      { body: order, authorization, timeoutMilliseconds: this.orderTimeoutMilliseconds },
    );
    return response.data;
  }

  async profiles(authorization: ImperialAuthorization): Promise<ValidatedProfiles> {
    const response = await this.client.getValidated(
      "/api/v1/passthrough/users/{wallet}/profiles",
      tradingProfilesResponseSchema,
      { path: { wallet: authorization.wallet }, authorization },
    );
    return response.data;
  }

  /**
   * The cross-margin account's Armada balance that an isolated open draws from before the profile's idle USDC, and
   * whether the Cross leverage rule binds. Read without `asset`, which selects the cross-margin account.
   */
  async armadaOpenFunding(
    authorization: ImperialAuthorization,
    profileIndex: number,
  ): Promise<ValidatedArmadaOpenFunding> {
    const response = await this.client.getValidated(
      "/api/v1/armada/margin",
      armadaOpenFundingSchema,
      {
        query: { wallet: authorization.wallet, profileIndex },
        authorization,
      },
    );
    return response.data;
  }

  async positions(authorization: ImperialAuthorization): Promise<ValidatedPositions> {
    const response = await this.client.getValidated("/api/v1/positions", positionsResponseSchema, {
      query: { walletAddress: authorization.wallet },
      authorization,
    });
    return response.data;
  }

  async liveOrders(authorization: ImperialAuthorization): Promise<ValidatedLiveOrders> {
    const response = await this.client.getValidated("/api/v1/orders", liveOrdersResponseSchema, {
      query: { walletAddress: authorization.wallet },
      authorization,
    });
    return response.data;
  }

  /** Orders the profile created since `sinceSeconds` (Unix seconds), newest first. */
  async orderHistorySince(
    authorization: ImperialAuthorization,
    profileIndex: number,
    sinceSeconds: number,
  ): Promise<ValidatedOrderHistory> {
    const response = await this.client.getValidated(
      "/api/v1/order-history",
      orderHistoryResponseSchema,
      {
        query: {
          walletAddress: authorization.wallet,
          profileIndex,
          from: Math.max(0, Math.floor(sinceSeconds)),
          limit: ORDER_HISTORY_CHECK_LIMIT,
        },
        authorization,
      },
    );
    return response.data;
  }
}
