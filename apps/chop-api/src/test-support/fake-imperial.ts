// File: apps/chop-api/src/test-support/fake-imperial.ts
// Purpose: test double for Imperial used by chop-api's tests and the offline load test. It answers REST calls from
// recorded real responses (market list, halt status, balances, margin, profiles, build-tx refusals, and the order
// ticket's quote, liquidation preview, availability and account reads), answers the sign-in, builder summary,
// preflight and order endpoints with scripted answers, records every request (with its Authorization header and body)
// so tests can check what chop-api sends upstream, and exposes a scripted /ws/market socket that replays recorded
// stream frames. Test-only; the build excludes test-support.

import type {
  FetchImplementation,
  MarketStreamConnectionHandlers,
  MarketStreamConnector,
} from "@the-chop/imperial-client";
import recordedBalances from "./recorded-mobile-balances.json" with { type: "json" };
import recordedFunds from "./recorded-funds-responses.json" with { type: "json" };
import recordedHalts from "./recorded-halt-status.json" with { type: "json" };
import recordedMarkets from "./recorded-armada-markets.json" with { type: "json" };
import recordedFrames from "./recorded-market-stream-frames.json" with { type: "json" };
import recordedTradingReads from "./recorded-trading-reads.json" with { type: "json" };

/** Recording time of the fixtures; tests pin their clock near it so ages are realistic. */
export const FIXTURE_CLOCK_START = Date.parse("2026-12-13T13:24:28.000Z");
export const RECORDED_MARKET_SYMBOLS = recordedMarkets.body.map((market) => market.symbol);
export const RECORDED_LAST_MODIFIED = recordedMarkets.headers["last-modified"];
/** The wallet in the recorded balances answer (a throwaway, never-funded test wallet). */
export const RECORDED_BALANCES_WALLET = recordedBalances.body.wallet;

/** JWT-shaped token the fake issues; made up for tests, never issued by Imperial. */
export const FAKE_IMPERIAL_JWT =
  "eyJhbGciOiJFZERTQSJ9.eyJ3YWxsZXQiOiJmYWtlLWltcGVyaWFsIn0.ZmFrZS1zaWduYXR1cmUtZm9yLXRlc3Rz";

export interface UpstreamRequest {
  readonly path: string;
  readonly query: URLSearchParams;
  readonly at: number;
  readonly method: string;
  /** The Authorization header chop-api sent, or null. */
  readonly authorization: string | null;
  /** The JSON body chop-api sent, parsed, or null. */
  readonly body: unknown;
}

export type UpstreamAnswer = (request: UpstreamRequest) => Response | Promise<Response>;

export interface ScriptedStreamSocket {
  readonly url: URL;
  readonly handlers: MarketStreamConnectionHandlers;
  readonly sent: string[];
  closed: boolean;
}

export function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** The recorded market list, answered as Imperial's CDN answered it. */
export function recordedMarketListResponse(): Response {
  return jsonResponse(200, recordedMarkets.body, {
    "last-modified": recordedMarkets.headers["last-modified"],
    "cache-control": recordedMarkets.headers["cache-control"],
  });
}

/** Halt answers: recorded bodies for BTC and SPY, the same not-halted shape for other listed markets. */
export function recordedHaltResponse(asset: string): Response {
  if (asset === "BTC") {
    return jsonResponse(200, recordedHalts.btc);
  }
  if (asset === "SPY") {
    return jsonResponse(200, recordedHalts.spy);
  }
  if (RECORDED_MARKET_SYMBOLS.includes(asset)) {
    return jsonResponse(200, { ...recordedHalts.btc, market: asset });
  }
  return jsonResponse(recordedHalts.unlisted.status, recordedHalts.unlisted.body);
}

export function recordedFrame(index: number): unknown {
  const frame = recordedFrames.frames[index];
  if (frame === undefined) {
    throw new Error(`recorded stream frame ${index} missing`);
  }
  return frame;
}

export class FakeImperial {
  readonly requests: UpstreamRequest[] = [];
  readonly sockets: ScriptedStreamSocket[] = [];
  marketsAnswer: UpstreamAnswer = () => recordedMarketListResponse();
  haltAnswer: UpstreamAnswer = (request) => recordedHaltResponse(request.query.get("asset") ?? "");
  connectAnswer: UpstreamAnswer = () => jsonResponse(200, { code: "fake-connect-code" });
  exchangeAnswer: UpstreamAnswer = () =>
    jsonResponse(200, {
      jwt: FAKE_IMPERIAL_JWT,
      expiresAt: Math.floor(this.now() / 1000) + 2_592_000,
    });
  revokeAnswer: UpstreamAnswer = () => jsonResponse(200, { success: true });
  balancesAnswer: UpstreamAnswer = () => jsonResponse(200, recordedBalances.body);
  // Deposit and withdraw (T5). Recorded answers by default; build-tx has no default because each test builds its
  // own signed transaction (test-support/test-transaction.ts).
  /**
   * A funds test's scripted answer for GET /armada/margin, or null. When set it takes precedence over
   * `armadaMarginAnswer`, the order ticket tests' answer for the same endpoint.
   */
  marginAnswer: UpstreamAnswer | null = null;
  buildTransferAnswer: UpstreamAnswer = () =>
    jsonResponse(
      recordedFunds.depositExceedsBalance.status,
      recordedFunds.depositExceedsBalance.body,
    );
  quoteAnswer: UpstreamAnswer = () => jsonResponse(200, recordedTradingReads.quote);
  liquidationPreviewAnswer: UpstreamAnswer = () =>
    jsonResponse(200, recordedTradingReads.liquidationPreview);
  openAvailabilityAnswer: UpstreamAnswer = () =>
    jsonResponse(200, recordedTradingReads.openAvailability);
  profilesAnswer: UpstreamAnswer = () => jsonResponse(200, recordedTradingReads.profiles);
  positionsAnswer: UpstreamAnswer = () => jsonResponse(200, recordedTradingReads.positions);
  armadaMarginAnswer: UpstreamAnswer = () => jsonResponse(200, recordedTradingReads.armadaMargin);
  liveOrdersAnswer: UpstreamAnswer = () => jsonResponse(200, recordedTradingReads.orders);
  orderHistoryAnswer: UpstreamAnswer = () => jsonResponse(200, recordedTradingReads.orderHistory);
  /** Imperial answers an unknown code with 404 {"error":"Unknown builder code"} (seen live 2026-12-13). */
  builderSummaryAnswer: UpstreamAnswer = () => jsonResponse(404, { error: "Unknown builder code" });
  preflightAnswer: UpstreamAnswer = () => jsonResponse(200, { ok: true });
  /** An accepted market order, shaped as the spec's MobileOrderResponse. */
  orderAnswer: UpstreamAnswer = () =>
    jsonResponse(200, {
      success: true,
      makerOnly: false,
      postOnlyRejected: false,
      wouldCross: false,
      signature: "4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAn",
      orderPda: null,
    });

  constructor(private readonly now: () => number = Date.now) {}

  readonly fetch: FetchImplementation = async (input, init) => {
    const headers = new Headers(init.headers);
    const request: UpstreamRequest = {
      path: input.pathname,
      query: input.searchParams,
      at: this.now(),
      method: init.method ?? "GET",
      authorization: headers.get("authorization"),
      body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : null,
    };
    this.requests.push(request);
    switch (input.pathname) {
      case "/api/v1/armada/markets":
        return this.marketsAnswer(request);
      case "/api/v1/armada/halt":
        return this.haltAnswer(request);
      case "/api/v1/mobile/connect":
        return this.connectAnswer(request);
      case "/api/v1/mobile/exchange":
        return this.exchangeAnswer(request);
      case "/api/v1/mobile/revoke":
        return this.revokeAnswer(request);
      case "/api/v1/mobile/balances":
        return this.balancesAnswer(request);
      case "/api/v1/deposit/build-tx":
        return this.buildTransferAnswer(request);
      case "/api/v1/armada/quote":
        return this.quoteAnswer(request);
      case "/api/v1/armada/liquidation-preview":
        return this.liquidationPreviewAnswer(request);
      case "/api/v1/armada/open-availability":
        return this.openAvailabilityAnswer(request);
      case "/api/v1/positions":
        return this.positionsAnswer(request);
      case "/api/v1/armada/margin":
        return (this.marginAnswer ?? this.armadaMarginAnswer)(request);
      case "/api/v1/orders":
        return this.liveOrdersAnswer(request);
      case "/api/v1/order-history":
        return this.orderHistoryAnswer(request);
      case "/api/v1/mobile/builder/summary":
        return this.builderSummaryAnswer(request);
      case "/api/v1/mobile/orders/preflight":
        return this.preflightAnswer(request);
      case "/api/v1/mobile/orders":
        return this.orderAnswer(request);
      default:
        if (/^\/api\/v1\/passthrough\/users\/[^/]+\/profiles$/.test(input.pathname)) {
          return this.profilesAnswer(request);
        }
        return jsonResponse(404, { error: `fake Imperial has no route ${input.pathname}` });
    }
  };

  readonly connector: MarketStreamConnector = (url, handlers) => {
    const socket: ScriptedStreamSocket = { url, handlers, sent: [], closed: false };
    this.sockets.push(socket);
    return {
      send: (text) => {
        socket.sent.push(text);
      },
      close: () => {
        socket.closed = true;
      },
    };
  };

  requestsTo(path: string): number {
    return this.requests.filter((request) => request.path === path).length;
  }

  latestSocket(): ScriptedStreamSocket {
    const socket = this.sockets.at(-1);
    if (socket === undefined) {
      throw new Error("chop-api has not opened a market stream socket");
    }
    return socket;
  }

  /** Opens the latest socket and pushes the recorded snapshot frame. */
  openStreamWithSnapshot(): void {
    const socket = this.latestSocket();
    socket.handlers.onOpen();
    socket.handlers.onMessage(JSON.stringify(recordedFrame(0)));
  }

  pushFrame(frame: unknown): void {
    this.latestSocket().handlers.onMessage(JSON.stringify(frame));
  }
}

/** Polls `predicate` on real timers until it holds; for waiting on chop-api's background refresh in tests. */
export async function waitUntil(
  predicate: () => boolean,
  timeoutMilliseconds = 2_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMilliseconds;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("condition not met before timeout");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
