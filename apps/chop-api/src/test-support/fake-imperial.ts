// File: apps/chop-api/src/test-support/fake-imperial.ts
// Purpose: test double for Imperial used by chop-api's tests and the offline load test. It answers REST calls from
// recorded real responses (market list and halt status), records every request so tests can count what chop-api
// sends upstream, and exposes a scripted /ws/market socket that replays recorded stream frames. Test-only; the
// build excludes test-support.

import type {
  FetchImplementation,
  MarketStreamConnectionHandlers,
  MarketStreamConnector,
} from "@the-chop/imperial-client";
import recordedHalts from "./recorded-halt-status.json" with { type: "json" };
import recordedMarkets from "./recorded-armada-markets.json" with { type: "json" };
import recordedFrames from "./recorded-market-stream-frames.json" with { type: "json" };

/** Recording time of the fixtures; tests pin their clock near it so ages are realistic. */
export const FIXTURE_CLOCK_START = Date.parse("2026-12-13T13:24:28.000Z");
export const RECORDED_MARKET_SYMBOLS = recordedMarkets.body.map((market) => market.symbol);
export const RECORDED_LAST_MODIFIED = recordedMarkets.headers["last-modified"];

export interface UpstreamRequest {
  readonly path: string;
  readonly query: URLSearchParams;
  readonly at: number;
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

  constructor(private readonly now: () => number = Date.now) {}

  readonly fetch: FetchImplementation = async (input) => {
    const request: UpstreamRequest = {
      path: input.pathname,
      query: input.searchParams,
      at: this.now(),
    };
    this.requests.push(request);
    switch (input.pathname) {
      case "/api/v1/armada/markets":
        return this.marketsAnswer(request);
      case "/api/v1/armada/halt":
        return this.haltAnswer(request);
      default:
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
