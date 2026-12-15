// File: apps/chop-api/src/routes/trading.test.ts
// Purpose: HTTP-level tests for the order ticket routes (T6), driven with inject() and a scripted Imperial that
// answers from recorded real responses: the builder fee verdict and defaults, the preview's two separate fees and
// liquidation projection, refusals passed through verbatim, exactly one POST per order (no retry on a lost
// connection or an Imperial 5xx), double-submit refusals, closes that take their side from Imperial's position row,
// opens refused on cross margin profiles, the post-submit order check, and that neither the JWT nor the builder code ever reaches a log line or a response.

import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config/env.js";
import { buildServer, type ErrorResponse } from "../server.js";
import recordedTradingReads from "../test-support/recorded-trading-reads.json" with { type: "json" };
import {
  FAKE_IMPERIAL_JWT,
  FakeImperial,
  jsonResponse,
  waitUntil,
} from "../test-support/fake-imperial.js";
import type {
  OrderCheckResponse,
  OrderResultResponse,
  PreflightResponse,
  TradePreviewResponse,
  TradingAccountResponse,
  TradingConfigResponse,
} from "./trading.js";

const WALLET = "7Go9xMySK6w9LJEYpsY44oUo2coEou1rV4tJ4MkgnXP";
const BUILDER_CODE = "CHOPTESTCODE";
const AUTHORIZATION = { authorization: `Bearer ${FAKE_IMPERIAL_JWT}` };

/** A verbatim refusal text with punctuation and spacing that a paraphrase would lose. */
const IMPERIAL_REFUSAL_TEXT = "Order rejected: fill price outside slippage tolerance (band 1.00%).";

function builderSummary(feeBps: number) {
  return {
    code: BUILDER_CODE,
    builderName: "The Chop",
    feeBps,
    feeRate1e6: Math.round(feeBps * 100),
    active: true,
    accruedUsdcBase: 0,
    paidUsdcBase: 0,
    claimableUsdcBase: 0,
    payouts: [],
  };
}

function openPositionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "7d0b2f2e-3f3c-4b55-9a3e-1df7c0a1e9a1",
    positionPda: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
    wallet: WALLET,
    source: "armada",
    side: "short",
    asset: "BTC",
    totalFeesUsd: "0.02",
    fees: {},
    status: "open",
    openedAt: Math.floor(Date.now() / 1000) - 60,
    lastActionAt: Math.floor(Date.now() / 1000) - 60,
    underwriter: "7",
    actions: [],
    profileIndex: 0,
    sizeUsd: "100.00",
    entryPrice: "47900.0",
    markPrice: "47785.1",
    liquidationPrice: "52600.0",
    collateralUsd: "10.00",
    sunriseMarginSeat: "2",
    ...overrides,
  };
}

describe("trading routes", () => {
  let imperial: FakeImperial;
  let server: FastifyInstance;
  let logLines: string[];

  async function startServer(environment: Record<string, string> = {}): Promise<void> {
    logLines = [];
    server = await buildServer(
      loadConfig({
        NODE_ENV: "test",
        CHOP_API_LOG_LEVEL: "trace",
        CHOP_API_MARKET_STREAM_ENABLED: "false",
        ...environment,
      }),
      {
        fetch: imperial.fetch,
        streamConnector: imperial.connector,
        logDestination: {
          write: (line) => {
            logLines.push(line);
          },
        },
      },
    );
    await server.ready();
    // The market list arrives from the recorded REST answer shortly after ready.
    await waitUntil(() => imperial.requestsTo("/api/v1/armada/markets") > 0);
  }

  async function startWithBuilderCode(feeBps = 2): Promise<void> {
    imperial.builderSummaryAnswer = () => jsonResponse(200, builderSummary(feeBps));
    await startServer({ CHOP_API_BUILDER_CODE: BUILDER_CODE, CHOP_API_BUILDER_FEE_BPS: "2" });
    await waitUntil(() => imperial.requestsTo("/api/v1/mobile/builder/summary") > 0);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  async function marketsReady(): Promise<void> {
    await waitUntil(() => {
      return imperial.requestsTo("/api/v1/armada/markets") > 0;
    });
    // Give the service a tick to store the list.
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  beforeEach(() => {
    imperial = new FakeImperial();
  });

  afterEach(async () => {
    await server.close();
    const allLogs = logLines.join("\n");
    expect(allLogs).not.toContain(FAKE_IMPERIAL_JWT);
    expect(allLogs).not.toContain(BUILDER_CODE);
  });

  function previewUrl(overrides: Record<string, string> = {}): string {
    const query = new URLSearchParams({
      wallet: WALLET,
      profileIndex: "0",
      symbol: "BTC",
      side: "long",
      orderType: "market",
      collateralUsd: "10",
      leverage: "10",
      ...overrides,
    });
    return `/v1/trading/preview?${query.toString()}`;
  }

  function orderPayload(overrides: Record<string, unknown> = {}) {
    return {
      kind: "open_market",
      wallet: WALLET,
      profileIndex: 0,
      symbol: "BTC",
      clientOrderId: crypto.randomUUID(),
      slippageBps: 100,
      side: "long",
      collateralUsd: "10",
      leverage: 10,
      marketPrice: "47800",
      quoteId: "ade717d4-0916-4d4a-b710-5c280bc95e47",
      ...overrides,
    };
  }

  function postOrder(payload: object) {
    return server.inject({
      method: "POST",
      url: "/v1/trading/orders",
      headers: AUTHORIZATION,
      payload,
    });
  }

  function orderPosts() {
    return imperial.requests.filter((request) => request.path === "/api/v1/mobile/orders");
  }

  describe("GET /v1/trading/config", () => {
    it("reports the builder fee as not configured, with the configured defaults", async () => {
      await startServer({
        CHOP_API_DEFAULT_LEVERAGE_CAP: "5",
        CHOP_API_DEFAULT_SLIPPAGE_BPS: "50",
      });
      const response = await server.inject({ method: "GET", url: "/v1/trading/config" });
      expect(response.statusCode).toBe(200);
      expect(response.json<TradingConfigResponse>()).toEqual({
        builderFee: { status: "inactive", reason: "not_configured" },
        defaults: { leverageCap: 5, slippageBps: 50 },
      });
      expect(imperial.requestsTo("/api/v1/mobile/builder/summary")).toBe(0);
    });

    it("reports the fee active once Imperial confirms the code, without revealing the code", async () => {
      await startWithBuilderCode();
      const response = await server.inject({ method: "GET", url: "/v1/trading/config" });
      expect(response.json<TradingConfigResponse>().builderFee).toEqual({
        status: "active",
        feeBps: 2,
      });
      expect(response.body).not.toContain(BUILDER_CODE);
    });

    it("keeps the fee off when Imperial's rate differs from the configured one", async () => {
      await startWithBuilderCode(3);
      const response = await server.inject({ method: "GET", url: "/v1/trading/config" });
      expect(response.json<TradingConfigResponse>().builderFee).toEqual({
        status: "inactive",
        reason: "rate_mismatch",
      });
    });
  });

  describe("GET /v1/trading/preview", () => {
    it("needs a session", async () => {
      await startServer();
      const response = await server.inject({ method: "GET", url: previewUrl() });
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorResponse>().error.code).toBe("MISSING_SESSION");
    });

    it("prices a draft with Imperial's fee and no builder fee when none is active", async () => {
      await startServer();
      await marketsReady();
      const response = await server.inject({
        method: "GET",
        url: previewUrl(),
        headers: AUTHORIZATION,
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      const body = response.json<TradePreviewResponse>();
      expect(body.notionalUsd).toBe(100);
      expect(body.quote.expiresAt - body.quote.servedAt).toBe(20_000);
      expect(body.fees.imperialFeeBps).toBe(1);
      expect(body.fees.imperialFeeUsd).toBe(0.01);
      expect(body.fees.builderFeeUsd).toBeNull();
      expect(body.fees.builderFee).toEqual({ status: "inactive", reason: "not_configured" });
      expect(body.liquidation.available).toBe(true);
      if (body.liquidation.available) {
        expect(body.liquidation.price).toBeGreaterThan(0);
        expect(body.liquidation.distancePercent).toBeGreaterThan(9);
        expect(body.liquidation.collateralAtRiskUsd).toBe(10);
      }
      expect(body.availability).toEqual({ checked: true, available: true, reason: null });

      // Every Imperial call carried the trader's session, so it counts against their wallet's budget.
      const tradingCalls = imperial.requests.filter(
        (request) =>
          request.path.startsWith("/api/v1/armada/") && request.path !== "/api/v1/armada/markets",
      );
      expect(tradingCalls.map((request) => request.path).sort()).toEqual([
        "/api/v1/armada/liquidation-preview",
        "/api/v1/armada/open-availability",
        "/api/v1/armada/quote",
      ]);
      for (const call of tradingCalls) {
        expect(call.authorization).toBe(`Bearer ${FAKE_IMPERIAL_JWT}`);
      }
      const liquidationCall = tradingCalls.find(
        (request) => request.path === "/api/v1/armada/liquidation-preview",
      );
      expect(liquidationCall?.query.get("marketPrice")).not.toBeNull();
      expect(liquidationCall?.query.has("builderCode")).toBe(false);
    });

    it("adds The Chop's fee as its own line when the builder code is active", async () => {
      await startWithBuilderCode();
      await marketsReady();
      const response = await server.inject({
        method: "GET",
        url: previewUrl({ collateralUsd: "100", leverage: "20" }),
        headers: AUTHORIZATION,
      });
      const body = response.json<TradePreviewResponse>();
      expect(body.notionalUsd).toBe(2_000);
      expect(body.fees.imperialFeeUsd).toBe(0.2);
      expect(body.fees.builderFeeUsd).toBe(0.4);
      expect(body.fees.totalFeeUsd).toBe(0.6);
      expect(body.fees.builderFee).toEqual({ status: "active", feeBps: 2 });
      expect(response.body).not.toContain(BUILDER_CODE);
      const liquidationCall = imperial.requests.find(
        (request) => request.path === "/api/v1/armada/liquidation-preview",
      );
      expect(liquidationCall?.query.get("builderCode")).toBe(BUILDER_CODE);
    });

    it("refuses leverage above the market's cap before calling Imperial", async () => {
      await startServer();
      await marketsReady();
      const response = await server.inject({
        method: "GET",
        url: previewUrl({ leverage: "500" }),
        headers: AUTHORIZATION,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorResponse>().error.message).toBe(
        "Leverage can't exceed 232.46x for BTC.",
      );
      expect(imperial.requestsTo("/api/v1/armada/quote")).toBe(0);
    });

    it("passes Imperial's quote refusal through verbatim", async () => {
      imperial.quoteAnswer = () => jsonResponse(400, { error: IMPERIAL_REFUSAL_TEXT });
      await startServer();
      await marketsReady();
      const response = await server.inject({
        method: "GET",
        url: previewUrl(),
        headers: AUTHORIZATION,
      });
      expect(response.statusCode).toBe(422);
      expect(response.json<ErrorResponse>().error).toEqual({
        code: "QUOTE_REFUSED",
        message: IMPERIAL_REFUSAL_TEXT,
      });
    });

    it("reports an ended session when Imperial refuses the JWT", async () => {
      imperial.quoteAnswer = () => jsonResponse(401, { error: "Invalid token" });
      await startServer();
      await marketsReady();
      const response = await server.inject({
        method: "GET",
        url: previewUrl(),
        headers: AUTHORIZATION,
      });
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorResponse>().error.code).toBe("SESSION_INVALID");
    });

    it("still prices the draft when the liquidation preview fails", async () => {
      imperial.liquidationPreviewAnswer = () => jsonResponse(503, { error: "busy" });
      await startServer();
      await marketsReady();
      const response = await server.inject({
        method: "GET",
        url: previewUrl(),
        headers: AUTHORIZATION,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json<TradePreviewResponse>().liquidation).toEqual({
        available: false,
        reason: "preview_failed",
      });
    });
  });

  describe("POST /v1/trading/orders", () => {
    it("places an accepted market order once, with the builder code added server-side", async () => {
      await startWithBuilderCode();
      await marketsReady();
      const response = await postOrder(orderPayload());
      expect(response.statusCode).toBe(200);
      const result = response.json<OrderResultResponse>();
      expect(result).toMatchObject({
        outcome: "accepted",
        kind: "open_market",
        symbol: "BTC",
        resting: false,
        duplicate: false,
        builderFeeBps: 2,
      });
      expect(response.body).not.toContain(BUILDER_CODE);
      const posts = orderPosts();
      expect(posts).toHaveLength(1);
      expect(posts[0]?.authorization).toBe(`Bearer ${FAKE_IMPERIAL_JWT}`);
      expect(posts[0]?.body).toMatchObject({
        wallet: WALLET,
        symbol: "BTC",
        underwriter: 7,
        action: 0,
        side: 0,
        orderType: 0,
        sizeUsd: 100_000_000,
        collateralAmount: 10_000_000,
        marketPrice: 47_800_000_000,
        builderCode: BUILDER_CODE,
        quoteId: "ade717d4-0916-4d4a-b710-5c280bc95e47",
      });
    });

    it("sends no builder code while the fee is not active", async () => {
      await startServer();
      await marketsReady();
      await postOrder(orderPayload());
      expect(orderPosts()[0]?.body).not.toHaveProperty("builderCode");
    });

    it("returns Imperial's refusal byte for byte", async () => {
      imperial.orderAnswer = () =>
        jsonResponse(200, {
          success: false,
          makerOnly: false,
          postOnlyRejected: false,
          wouldCross: false,
          error: IMPERIAL_REFUSAL_TEXT,
          errorCode: "SlippageExceeded",
          submissionOutcome: "rejected",
        });
      await startServer();
      await marketsReady();
      const result = (await postOrder(orderPayload())).json<OrderResultResponse>();
      expect(result.outcome).toBe("refused");
      if (result.outcome === "refused") {
        expect(result.refusal.message).toBe(IMPERIAL_REFUSAL_TEXT);
        expect(result.refusal.code).toBe("SlippageExceeded");
      }
      expect(orderPosts()).toHaveLength(1);
    });

    it.each([
      [
        "a dropped connection",
        (): Response => {
          throw new TypeError("socket hang up");
        },
        "connection_lost",
      ],
      [
        "an Imperial 503",
        (): Response => jsonResponse(503, { error: "order bot unavailable" }),
        "imperial_error",
      ],
      [
        "Imperial saying the order may have gone through",
        (): Response =>
          jsonResponse(200, {
            success: false,
            makerOnly: false,
            postOnlyRejected: false,
            wouldCross: false,
            error: "Order may still have gone through",
            submissionOutcome: "unknown",
          }),
        "imperial_unconfirmed",
      ],
    ])(
      "reports %s as unknown and never re-sends the order",
      async (_description, answer, reason) => {
        imperial.orderAnswer = answer;
        await startServer();
        await marketsReady();
        const result = (await postOrder(orderPayload())).json<OrderResultResponse>();
        expect(result).toMatchObject({ outcome: "unknown", reason });
        expect(orderPosts()).toHaveLength(1);
      },
    );

    it("refuses a replayed press of Confirm without contacting Imperial again", async () => {
      await startServer();
      await marketsReady();
      const payload = orderPayload();
      expect((await postOrder(payload)).statusCode).toBe(200);
      const replay = await postOrder(payload);
      expect(replay.statusCode).toBe(409);
      expect(replay.json<ErrorResponse>().error.code).toBe("DUPLICATE_SUBMISSION");
      expect(orderPosts()).toHaveLength(1);
    });

    it("refuses a second order on the same profile while the first is still with Imperial", async () => {
      let releaseFirst: (response: Response) => void = () => undefined;
      imperial.orderAnswer = () =>
        new Promise<Response>((resolve) => {
          releaseFirst = resolve;
        });
      await startServer();
      await marketsReady();
      const first = postOrder(orderPayload());
      await waitUntil(() => orderPosts().length === 1);
      const second = await postOrder(orderPayload());
      expect(second.statusCode).toBe(409);
      expect(second.json<ErrorResponse>().error.code).toBe("ORDER_IN_FLIGHT");
      releaseFirst(
        jsonResponse(200, {
          success: true,
          makerOnly: false,
          postOnlyRejected: false,
          wouldCross: false,
        }),
      );
      expect((await first).statusCode).toBe(200);
      expect(orderPosts()).toHaveLength(1);
    });

    it("closes a position on the side and seat Imperial reports for it", async () => {
      imperial.positionsAnswer = () =>
        jsonResponse(200, { dataList: [openPositionRow()], count: 1, totalCount: 1 });
      await startServer();
      await marketsReady();
      const response = await postOrder({
        kind: "close_market",
        wallet: WALLET,
        profileIndex: 0,
        symbol: "BTC",
        clientOrderId: crypto.randomUUID(),
        slippageBps: 100,
        positionId: "7d0b2f2e-3f3c-4b55-9a3e-1df7c0a1e9a1",
        marketPrice: "47785.1",
      });
      expect(response.statusCode).toBe(200);
      expect(orderPosts()[0]?.body).toMatchObject({
        action: 1,
        side: 1,
        closeBps: 10_000,
        extraData: { sunriseSeat: 2 },
      });
    });

    it("refuses to close a position Imperial does not list", async () => {
      await startServer();
      await marketsReady();
      const response = await postOrder({
        kind: "close_market",
        wallet: WALLET,
        profileIndex: 0,
        symbol: "BTC",
        clientOrderId: crypto.randomUUID(),
        slippageBps: 100,
        positionId: "missing",
        marketPrice: "47785.1",
      });
      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorResponse>().error.code).toBe("POSITION_NOT_FOUND");
      expect(orderPosts()).toHaveLength(0);
    });

    it("refuses malformed bodies with field names only", async () => {
      await startServer();
      await marketsReady();
      const response = await postOrder(orderPayload({ slippageBps: 0 }));
      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorResponse>().error.code).toBe("INVALID_ORDER");
      expect(orderPosts()).toHaveLength(0);
    });
  });

  describe("cross margin profiles", () => {
    function crossProfiles(): Response {
      return jsonResponse(200, {
        ...recordedTradingReads.profiles,
        profiles: recordedTradingReads.profiles.profiles.map((profile) => ({
          ...profile,
          marginMode: "unified",
        })),
      });
    }

    it("refuses an open before Imperial, on preflight and on order", async () => {
      imperial.profilesAnswer = () => crossProfiles();
      await startServer();
      await marketsReady();
      const preflight = await server.inject({
        method: "POST",
        url: "/v1/trading/preflight",
        headers: AUTHORIZATION,
        payload: orderPayload(),
      });
      expect(preflight.statusCode).toBe(422);
      expect(preflight.json<ErrorResponse>().error.code).toBe("ISOLATED_MARGIN_REQUIRED");
      const order = await postOrder(orderPayload());
      expect(order.statusCode).toBe(422);
      expect(order.json<ErrorResponse>().error.code).toBe("ISOLATED_MARGIN_REQUIRED");
      expect(imperial.requestsTo("/api/v1/mobile/orders/preflight")).toBe(0);
      expect(orderPosts()).toHaveLength(0);
    });

    it("refuses an open when the margin mode cannot be read", async () => {
      imperial.profilesAnswer = () =>
        jsonResponse(200, { ...recordedTradingReads.profiles, profiles: [] });
      await startServer();
      await marketsReady();
      const order = await postOrder(orderPayload());
      expect(order.json<ErrorResponse>().error.code).toBe("ISOLATED_MARGIN_REQUIRED");
      expect(orderPosts()).toHaveLength(0);
    });
  });

  describe("POST /v1/trading/preflight", () => {
    it("returns Imperial's verdict verbatim and places nothing", async () => {
      imperial.preflightAnswer = () =>
        jsonResponse(200, {
          ok: false,
          error: IMPERIAL_REFUSAL_TEXT,
          errorCode: "InsufficientBalance",
        });
      await startServer();
      await marketsReady();
      const response = await server.inject({
        method: "POST",
        url: "/v1/trading/preflight",
        headers: AUTHORIZATION,
        payload: orderPayload(),
      });
      expect(response.json<PreflightResponse>()).toEqual({
        ok: false,
        refusal: { message: IMPERIAL_REFUSAL_TEXT, code: "InsufficientBalance", details: null },
      });
      const preflightCall = imperial.requests.find(
        (request) => request.path === "/api/v1/mobile/orders/preflight",
      );
      expect(preflightCall?.body).not.toHaveProperty("quoteId");
      expect(orderPosts()).toHaveLength(0);
    });
  });

  describe("account reads", () => {
    it("reads the profile's margin mode and the market's positions", async () => {
      imperial.positionsAnswer = () =>
        jsonResponse(200, {
          dataList: [openPositionRow(), openPositionRow({ id: "other", asset: "SOL" })],
        });
      await startServer();
      const response = await server.inject({
        method: "GET",
        url: `/v1/trading/account?wallet=${WALLET}&profileIndex=0&symbol=btc`,
        headers: AUTHORIZATION,
      });
      const body = response.json<TradingAccountResponse>();
      expect(body.profile).toEqual({
        profileIndex: 0,
        marginMode: "isolated",
        positionMode: "one_way",
      });
      expect(body.openFunding).toEqual({ armadaDrawableUsd: 0 });
      expect(body.positions).toHaveLength(1);
      expect(body.positions[0]).toMatchObject({
        symbol: "BTC",
        side: "short",
        sizeUsd: 100,
        liquidationPrice: 52_600,
      });
    });

    it("reports the Armada balance an isolated open draws from, and null when it cannot be read", async () => {
      imperial.armadaMarginAnswer = () =>
        jsonResponse(200, {
          ...recordedTradingReads.armadaMargin,
          drawableUsd: 42.5,
        });
      await startServer();
      const read = async () =>
        (
          await server.inject({
            method: "GET",
            url: `/v1/trading/account?wallet=${WALLET}&profileIndex=0&symbol=btc`,
            headers: AUTHORIZATION,
          })
        ).json<TradingAccountResponse>();
      expect((await read()).openFunding).toEqual({ armadaDrawableUsd: 42.5 });
      imperial.armadaMarginAnswer = () => jsonResponse(503, { error: "unavailable" });
      const degraded = await read();
      expect(degraded.openFunding).toEqual({ armadaDrawableUsd: null });
      expect(degraded.profile.marginMode).toBe("isolated");
    });

    it("finds orders created since a submit when its outcome is unknown", async () => {
      const submittedAtSeconds = Math.floor(Date.now() / 1000);
      imperial.orderHistoryAnswer = () =>
        jsonResponse(200, {
          totalCount: 2,
          orders: [
            {
              orderPda: "newer",
              marketMint: "x",
              side: "long",
              orderType: "market",
              action: "increase",
              sizeUsd: "100",
              collateralAmount: "10",
              slippageBps: 100,
              displayStatus: "filled",
              status: "filled",
              underwriter: "7",
              profileIndex: 0,
              creationSignature: "s",
              createdAt: submittedAtSeconds + 1,
              fillCount: 1,
              childCount: 0,
              filledSizeUsd: "100",
              avgFillPrice: "47960.1",
            },
            {
              orderPda: "older",
              marketMint: "x",
              side: "long",
              orderType: "market",
              action: "increase",
              sizeUsd: "50",
              collateralAmount: "5",
              slippageBps: 100,
              displayStatus: "filled",
              status: "filled",
              underwriter: "7",
              profileIndex: 0,
              creationSignature: "s",
              createdAt: submittedAtSeconds - 3_600,
              fillCount: 1,
              childCount: 0,
            },
          ],
        });
      await startServer();
      const response = await server.inject({
        method: "GET",
        url: `/v1/trading/order-check?wallet=${WALLET}&profileIndex=0&symbol=BTC&since=${String(submittedAtSeconds * 1000)}`,
        headers: AUTHORIZATION,
      });
      const body = response.json<OrderCheckResponse>();
      expect(body.recentOrders.map((order) => order.orderPda)).toEqual(["newer"]);
      expect(body.recentOrders[0]).toMatchObject({
        status: "filled",
        filledSizeUsd: 100,
        averageFillPrice: 47_960.1,
      });
      const historyCall = imperial.requests.find(
        (request) => request.path === "/api/v1/order-history",
      );
      expect(Number(historyCall?.query.get("from"))).toBeLessThanOrEqual(submittedAtSeconds);
    });
  });
});
