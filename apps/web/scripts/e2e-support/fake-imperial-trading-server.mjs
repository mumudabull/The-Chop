// File: apps/web/scripts/e2e-support/fake-imperial-trading-server.mjs
// Purpose: TEST ONLY. A local stand-in for Imperial's market and trading endpoints, so the order ticket test (T6) runs
// without network access, accounts or funds. It answers the market list and halt status from chop-api's recorded
// Imperial fixtures, prices quotes and liquidation previews from those marks with Imperial's documented shapes
// (quoteId living 20 s, feeBps 1), keeps a per-wallet book of positions, orders and history that real POST
// /mobile/orders calls change, and lets the test script the next order's answer (accepted, refused with a message,
// a 503 with an unknown outcome). Sign-in and balances are forwarded to the T4 auth fake, which it starts on the next
// port; a trading call is accepted only with a JWT that fake issued and has not revoked. Every request is recorded so
// the test can count order POSTs. The profiles' margin mode and the Armada balance (GET /armada/margin) can be set
// by the test. Never imported by the app; the web build does not include scripts/.

import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bs58 from "bs58";
import { startFakeImperial } from "./fake-imperial-auth-server.mjs";

const supportDirectory = path.dirname(fileURLToPath(import.meta.url));
const chopApiFixtures = path.resolve(supportDirectory, "../../../chop-api/src/test-support");

const recordedMarkets = JSON.parse(
  readFileSync(path.join(chopApiFixtures, "recorded-armada-markets.json"), "utf8"),
);
const recordedTrading = JSON.parse(
  readFileSync(path.join(chopApiFixtures, "recorded-trading-reads.json"), "utf8"),
);
const recordedHalts = JSON.parse(
  readFileSync(path.join(chopApiFixtures, "recorded-halt-status.json"), "utf8"),
);

const QUOTE_LIFETIME_MILLISECONDS = 20_000;
const IMPERIAL_FEE_BPS = 1;
/** Matches the recorded maintenance margin (31 bps) closely enough for a plausible projection. */
const MAINTENANCE_MARGIN_FRACTION = 0.0031;
const MICRO = 1_000_000;
const ORACLE = 1_000_000_000;

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function marketFor(symbol) {
  return recordedMarkets.body.find((market) => market.symbol === symbol) ?? null;
}

function decimalText(value) {
  return String(Number(value.toFixed(6)));
}

/**
 * Starts the trading fake on `port` and the auth fake on `port + 1`. Returns the request log, the per-wallet book and
 * setters the test uses to script Imperial's next answers.
 */
export async function startFakeImperialTrading(port, options = {}) {
  const auth = await startFakeImperial(port + 1);
  const requests = [];
  const books = new Map();
  let builderSummary = options.builderSummary ?? null;
  /** Queue of scripted answers for POST /mobile/orders; empty means accept. */
  const orderScripts = [];
  let preflightRefusal = null;
  // Imperial's margin mode string for every profile: "isolated" (recorded default) or "unified" (cross).
  let profileMarginMode = "isolated";
  // The cross-margin account's Armada balance an isolated open draws from before idle profile USDC.
  let armadaDrawableUsd = 0;
  const usdcBaseUnits = options.usdcBaseUnits ?? 250 * MICRO;

  function bookFor(wallet) {
    let book = books.get(wallet);
    if (book === undefined) {
      book = { positions: [], liveOrders: [], history: [] };
      books.set(wallet, book);
    }
    return book;
  }

  function readJwt(request) {
    const match = /^Bearer (.+)$/.exec(request.headers.authorization ?? "");
    if (match === null) {
      return null;
    }
    const jwt = match[1];
    return auth.issuedJwts.includes(jwt) && !auth.revokedJwts.has(jwt) ? jwt : null;
  }

  function forwardToAuth(request, response, body) {
    const upstream = httpRequest(
      `${auth.origin}${request.url ?? "/"}`,
      { method: request.method, headers: { ...request.headers, host: new URL(auth.origin).host } },
      (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      },
    );
    upstream.on("error", () => {
      sendJson(response, 502, { error: "auth fake unreachable" });
    });
    upstream.end(body);
  }

  function quoteFor(url) {
    const market = marketFor(url.searchParams.get("asset") ?? "");
    if (market === null) {
      return { status: 400, body: { error: "Unknown asset" } };
    }
    const notionalUsd = Number(url.searchParams.get("notionalUsd"));
    const side = url.searchParams.get("side");
    const impactBps = 0.4 + notionalUsd / 50_000;
    const quotePrice = market.markPrice * (1 + ((side === "short" ? -1 : 1) * impactBps) / 10_000);
    const servedAtMs = Date.now();
    return {
      status: 200,
      body: {
        ...recordedTrading.quote,
        quoteId: randomUUID(),
        quote: {
          ...recordedTrading.quote.quote,
          market: market.symbol,
          mark: market.markPrice,
          hedgeCostBps: impactBps,
          chargedHedgeCostBps: impactBps,
          feeBps: IMPERIAL_FEE_BPS,
          allInBps: impactBps + IMPERIAL_FEE_BPS,
          quotePrice,
          notionalUsd,
          bookAgeMs: 80,
        },
        servedAtMs,
        expiresAtMs: servedAtMs + QUOTE_LIFETIME_MILLISECONDS,
      },
    };
  }

  function liquidationPreviewFor(url) {
    const market = marketFor(url.searchParams.get("asset") ?? "");
    if (market === null) {
      return { status: 400, body: { error: "Unknown asset" } };
    }
    if (
      url.searchParams.has("builderCode") &&
      builderSummary?.code !== url.searchParams.get("builderCode")
    ) {
      return { status: 400, body: { error: "Unknown builder code" } };
    }
    const sizeUsd = Number(url.searchParams.get("sizeUsd"));
    const collateralUsd = Number(url.searchParams.get("collateralUsd"));
    const side = url.searchParams.get("side");
    const entryPrice = Number(
      url.searchParams.get("limitPrice") ?? url.searchParams.get("marketPrice") ?? market.markPrice,
    );
    const leverage = sizeUsd / collateralUsd;
    const lossFraction = 1 / leverage - MAINTENANCE_MARGIN_FRACTION;
    const projectedLiquidationPrice =
      side === "short" ? entryPrice * (1 + lossFraction) : entryPrice * (1 - lossFraction);
    return {
      status: 200,
      body: {
        ...recordedTrading.liquidationPreview,
        projectedLiquidationPrice,
        entryPrice,
        opensSizeUsd: sizeUsd,
        positionSide: side,
      },
    };
  }

  /** Applies an accepted order to the wallet's book the way Imperial's keeper would, immediately. */
  function applyOrder(wallet, order) {
    const book = bookFor(wallet);
    const market = marketFor(order.symbol);
    const now = Math.floor(Date.now() / 1000);
    const orderPda = bs58.encode(randomBytes(32));
    const side = order.side === 0 ? "long" : "short";
    const sizeUsd = order.sizeUsd / MICRO;
    const historyRow = {
      orderPda,
      side,
      orderType: ["market", "limit", "stop_limit"][order.orderType] ?? "market",
      action: order.action === 0 ? "increase" : "decrease",
      sizeUsd: decimalText(sizeUsd),
      displayStatus: order.orderType === 0 ? "filled" : "open",
      createdAt: now,
      profileIndex: order.profileIndex,
      filledSizeUsd: order.orderType === 0 ? decimalText(sizeUsd) : null,
      avgFillPrice: order.orderType === 0 ? decimalText(order.marketPrice / MICRO) : null,
      statusReason: null,
    };
    book.history.unshift(historyRow);
    let closeFill = null;
    if (order.action === 0 && order.orderType === 0) {
      const leverage = order.sizeUsd / order.collateralAmount;
      const entry = order.marketPrice / MICRO;
      const lossFraction = 1 / leverage - MAINTENANCE_MARGIN_FRACTION;
      book.positions.push({
        id: randomUUID(),
        positionPda: bs58.encode(randomBytes(32)),
        asset: order.symbol,
        side,
        status: "open",
        openedAt: now,
        lastActionAt: now,
        profileIndex: order.profileIndex,
        sizeUsd: decimalText(sizeUsd),
        entryPrice: decimalText(entry),
        markPrice: decimalText(market?.markPrice ?? entry),
        liquidationPrice: decimalText(
          side === "short" ? entry * (1 + lossFraction) : entry * (1 - lossFraction),
        ),
        collateralUsd: decimalText(order.collateralAmount / MICRO),
        sunriseSeat: null,
        sunriseMarginSeat: "1",
      });
    } else if (order.action === 1 && order.orderType === 0) {
      const index = book.positions.findIndex(
        (position) => position.asset === order.symbol && position.side === side,
      );
      if (index !== -1) {
        const [closed] = book.positions.splice(index, 1);
        closeFill = {
          asset: closed.asset,
          side: closed.side,
          exitPrice: decimalText(order.marketPrice / MICRO),
          sizeClosedUsd: closed.sizeUsd,
          fullyClosed: true,
        };
      }
    } else {
      book.liveOrders.push({
        orderPda,
        marketMint: bs58.encode(randomBytes(32)),
        side,
        orderType: historyRow.orderType,
        action: historyRow.action,
        sizeUsd: historyRow.sizeUsd,
        status: "open",
        createdAt: now,
        profileIndex: order.profileIndex,
        triggerPrice: order.triggerPrice > 0 ? decimalText(order.triggerPrice / ORACLE) : null,
      });
    }
    return { orderPda, closeFill };
  }

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${String(port)}`);
      const rawBody = await readBody(request);
      const body = rawBody.length === 0 ? null : JSON.parse(rawBody.toString("utf8"));
      requests.push({ method: request.method, path: url.pathname, query: url.search, body });
      const route = `${request.method ?? ""} ${url.pathname}`;

      if (route === "GET /api/v1/armada/markets") {
        return sendJson(response, 200, recordedMarkets.body);
      }
      if (route === "GET /api/v1/armada/halt") {
        const market = marketFor(url.searchParams.get("asset") ?? "");
        return market === null
          ? sendJson(response, 400, { error: "Unknown market" })
          : sendJson(response, 200, { ...recordedHalts.btc, market: market.symbol });
      }
      if (route === "GET /api/v1/mobile/builder/summary") {
        return builderSummary !== null && url.searchParams.get("code") === builderSummary.code
          ? sendJson(response, 200, builderSummary)
          : sendJson(response, 404, { error: "Unknown builder code" });
      }
      if (route === "GET /api/v1/mobile/balances") {
        // Answered here so the test controls the balance; the session check matches the auth fake's.
        const jwt = readJwt(request);
        if (jwt === null) {
          return sendJson(response, 401, { error: "Invalid JWT: InvalidToken" });
        }
        const wallet = JSON.parse(
          Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"),
        ).wallet;
        return sendJson(response, 200, {
          wallet,
          profiles: [0, 1, 2, 3, 4, 5].map((profileIndex) => ({
            profileIndex,
            profilePda: bs58.encode(randomBytes(32)),
            usdc: profileIndex === 0 ? usdcBaseUnits : 0,
          })),
        });
      }

      const tradingRoutes = [
        "GET /api/v1/armada/quote",
        "GET /api/v1/armada/liquidation-preview",
        "GET /api/v1/armada/open-availability",
        "GET /api/v1/positions",
        "GET /api/v1/armada/margin",
        "GET /api/v1/orders",
        "GET /api/v1/order-history",
        "POST /api/v1/mobile/orders/preflight",
        "POST /api/v1/mobile/orders",
      ];
      const isProfilesRoute = /^GET \/api\/v1\/passthrough\/users\/[^/]+\/profiles$/.test(route);
      if (!tradingRoutes.includes(route) && !isProfilesRoute) {
        return forwardToAuth(request, response, rawBody);
      }
      if (readJwt(request) === null) {
        return sendJson(response, 401, { error: "Invalid JWT: InvalidToken" });
      }
      const wallet =
        url.searchParams.get("wallet") ??
        url.searchParams.get("walletAddress") ??
        body?.wallet ??
        "";
      const book = bookFor(wallet);

      switch (route) {
        case "GET /api/v1/armada/quote": {
          const answer = quoteFor(url);
          return sendJson(response, answer.status, answer.body);
        }
        case "GET /api/v1/armada/liquidation-preview": {
          const answer = liquidationPreviewFor(url);
          return sendJson(response, answer.status, answer.body);
        }
        case "GET /api/v1/armada/open-availability":
          return sendJson(response, 200, { available: true });
        case "GET /api/v1/positions":
          return sendJson(response, 200, {
            ...recordedTrading.positions,
            dataList: book.positions,
          });
        case "GET /api/v1/armada/margin":
          return sendJson(response, 200, {
            ...recordedTrading.armadaMargin,
            drawableUsd: armadaDrawableUsd,
          });
        case "GET /api/v1/orders":
          return sendJson(response, 200, {
            ...recordedTrading.orders,
            passthroughOrders: book.liveOrders,
          });
        case "GET /api/v1/order-history":
          return sendJson(response, 200, { orders: book.history, totalCount: book.history.length });
        case "POST /api/v1/mobile/orders/preflight":
          return preflightRefusal === null
            ? sendJson(response, 200, { ok: true })
            : sendJson(response, 200, {
                ok: false,
                error: preflightRefusal.message,
                errorCode: preflightRefusal.code,
              });
        case "POST /api/v1/mobile/orders": {
          const script = orderScripts.shift() ?? { kind: "accept" };
          if (script.kind === "refuse") {
            return sendJson(response, 200, {
              success: false,
              error: script.message,
              errorCode: script.code ?? null,
              submissionOutcome: "rejected",
            });
          }
          if (script.kind === "server_error_after_placing") {
            // The order lands, but the answer is a 5xx: the outcome is unknown to chop-api.
            applyOrder(wallet, body);
            return sendJson(response, 503, {
              error: "Upstream timeout while confirming submission",
            });
          }
          const placed = applyOrder(wallet, body);
          return sendJson(response, 200, {
            success: true,
            orderPda: placed.orderPda,
            signature: bs58.encode(randomBytes(64)),
            closeFill: placed.closeFill,
          });
        }
        default:
          if (isProfilesRoute) {
            return sendJson(response, 200, {
              ...recordedTrading.profiles,
              profiles: recordedTrading.profiles.profiles.map((profile) => ({
                ...profile,
                marginMode: profileMarginMode,
              })),
            });
          }
          return sendJson(response, 404, { error: `fake Imperial has no route ${url.pathname}` });
      }
    })().catch((error) => {
      sendJson(response, 500, { error: String(error) });
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  return {
    origin: `http://127.0.0.1:${String(port)}`,
    auth,
    requests,
    books,
    orderPosts: () =>
      requests.filter((entry) => entry.method === "POST" && entry.path === "/api/v1/mobile/orders"),
    scriptNextOrder(script) {
      orderScripts.push(script);
    },
    setPreflightRefusal(refusal) {
      preflightRefusal = refusal;
    },
    setBuilderSummary(summary) {
      builderSummary = summary;
    },
    setProfileMarginMode(marginMode) {
      profileMarginMode = marginMode;
    },
    setArmadaDrawableUsd(amountUsd) {
      armadaDrawableUsd = amountUsd;
    },
    async close() {
      await new Promise((resolve) => {
        server.close(resolve);
      });
      await auth.close();
    },
  };
}
