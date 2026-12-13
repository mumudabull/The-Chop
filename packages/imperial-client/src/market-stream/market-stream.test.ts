// File: packages/imperial-client/src/market-stream/market-stream.test.ts
// Purpose: tests for ImperialMarketStream with a scripted in-memory socket and fake timers: subscribe on open,
// snapshot versus update frames from recorded Imperial traffic, per-ticker validation, keepalive pings, stale and
// connect-timeout detection, jittered reconnect backoff, and a clean stop.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import recordedFrames from "../test-support/recorded-market-stream-frames.json" with { type: "json" };
import {
  ImperialMarketStream,
  buildMarketStreamUrl,
  type MarketStreamConnectionHandlers,
  type MarketStreamConnector,
  type MarketStreamEvent,
} from "./market-stream.js";

/** A socket the test drives by hand. */
interface ScriptedSocket {
  readonly url: URL;
  readonly handlers: MarketStreamConnectionHandlers;
  readonly sent: string[];
  closedWith: { code: number; reason: string } | null;
}

function createScriptedConnector(): {
  connector: MarketStreamConnector;
  sockets: ScriptedSocket[];
} {
  const sockets: ScriptedSocket[] = [];
  const connector: MarketStreamConnector = (url, handlers) => {
    const socket: ScriptedSocket = { url, handlers, sent: [], closedWith: null };
    sockets.push(socket);
    return {
      send: (text) => {
        socket.sent.push(text);
      },
      close: (code, reason) => {
        socket.closedWith = { code, reason };
      },
    };
  };
  return { connector, sockets };
}

function lastSocket(sockets: readonly ScriptedSocket[]): ScriptedSocket {
  const socket = sockets.at(-1);
  if (socket === undefined) {
    throw new Error("no socket was opened");
  }
  return socket;
}

function frameText(index: number): string {
  const frame = recordedFrames.frames[index];
  if (frame === undefined) {
    throw new Error(`recorded frame ${index} missing`);
  }
  return JSON.stringify(frame);
}

describe("buildMarketStreamUrl", () => {
  it("maps the https API origin to wss://host/ws/market", () => {
    expect(buildMarketStreamUrl("https://api.imperial.trade").href).toBe(
      "wss://api.imperial.trade/ws/market",
    );
  });

  it("maps a loopback http origin to ws", () => {
    expect(buildMarketStreamUrl("http://127.0.0.1:9000").href).toBe(
      "ws://127.0.0.1:9000/ws/market",
    );
  });
});

describe("ImperialMarketStream", () => {
  let events: MarketStreamEvent[];
  let scripted: ReturnType<typeof createScriptedConnector>;
  let stream: ImperialMarketStream;

  beforeEach(() => {
    vi.useFakeTimers();
    events = [];
    scripted = createScriptedConnector();
    stream = new ImperialMarketStream({
      connector: scripted.connector,
      onEvent: (event) => events.push(event),
      random: () => 0.5,
    });
  });

  afterEach(() => {
    stream.stop();
    vi.useRealTimers();
  });

  const tickerEvents = (): Extract<MarketStreamEvent, { type: "tickers" }>[] =>
    events.filter(
      (event): event is Extract<MarketStreamEvent, { type: "tickers" }> => event.type === "tickers",
    );

  it("subscribes to every market's tickers once the socket opens", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    expect(socket.url.href).toBe("wss://api.imperial.trade/ws/market");
    expect(stream.state).toBe("connecting");

    socket.handlers.onOpen();

    expect(stream.state).toBe("open");
    expect(socket.sent).toEqual([JSON.stringify({ type: "subscribe_armada_tickers" })]);
  });

  it("subscribes to named symbols when configured", () => {
    stream = new ImperialMarketStream({
      connector: scripted.connector,
      onEvent: () => undefined,
      symbols: ["BTC", "SOL"],
    });
    stream.start();
    lastSocket(scripted.sockets).handlers.onOpen();

    expect(lastSocket(scripted.sockets).sent[0]).toBe(
      JSON.stringify({ type: "subscribe_armada_tickers", symbols: ["BTC", "SOL"] }),
    );
  });

  it("marks the first tickers frame as the snapshot and later ones as updates (recorded frames)", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();

    socket.handlers.onMessage(frameText(0));
    socket.handlers.onMessage(frameText(1));

    const [snapshot, update] = tickerEvents();
    expect(snapshot?.isSnapshot).toBe(true);
    expect(snapshot?.tickers.map((ticker) => ticker.symbol).sort()).toEqual(
      ["BTC", "ETH", "NVDA", "QQQ", "SOL", "SPY", "TSLA"].sort(),
    );
    expect(update?.isSnapshot).toBe(false);

    const btc = snapshot?.tickers.find((ticker) => ticker.symbol === "BTC");
    expect(btc).toEqual({
      symbol: "BTC",
      markPrice: 47783.5,
      dailyPriceChangePercent: -0.45663337048340225,
      bestBid: 47778.9,
      bestAsk: 47780.7,
      observedAtMilliseconds: 1797168266568,
    });
  });

  it("reports pongs as heartbeats", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    socket.handlers.onMessage(frameText(2));

    expect(events.some((event) => event.type === "heartbeat")).toBe(true);
  });

  it("drops invalid tickers but keeps the valid ones in the same frame", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    socket.handlers.onMessage(
      JSON.stringify({
        type: "armada_tickers",
        tickers: [
          {
            symbol: "BTC",
            mark_price: 1,
            daily_price_change_pct: null,
            best_bid: null,
            best_ask: null,
            observed_at_unix_ms: 1,
          },
          { symbol: "ETH", mark_price: "not a number" },
        ],
        removed: ["OLD"],
      }),
    );

    const [frame] = tickerEvents();
    expect(frame?.tickers.map((ticker) => ticker.symbol)).toEqual(["BTC"]);
    expect(frame?.removedSymbols).toEqual(["OLD"]);
    expect(events.some((event) => event.type === "frame_rejected")).toBe(true);
  });

  it("rejects frames that are not JSON or have no type, without dropping the socket", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    socket.handlers.onMessage("not json");
    socket.handlers.onMessage(JSON.stringify({ hello: "world" }));

    expect(events.filter((event) => event.type === "frame_rejected")).toHaveLength(2);
    expect(stream.state).toBe("open");
  });

  it("surfaces server error frames", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    socket.handlers.onMessage(JSON.stringify({ type: "error", code: "subscribe_rate_limited" }));

    expect(events).toContainEqual({
      type: "server_error",
      code: "subscribe_rate_limited",
      message: null,
    });
  });

  it("sends an application ping on the keepalive interval", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    // Keep the socket fresh so the stale watchdog does not fire first.
    vi.advanceTimersByTime(19_000);
    socket.handlers.onMessage(frameText(2));
    vi.advanceTimersByTime(1_000);

    expect(socket.sent).toContain(JSON.stringify({ type: "ping" }));
  });

  it("reconnects with backoff after the socket closes, and subscribes again", () => {
    stream.start();
    const first = lastSocket(scripted.sockets);
    first.handlers.onOpen();
    first.handlers.onClose(1006, "");

    expect(stream.state).toBe("waiting_to_reconnect");
    const waiting = events.findLast((event) => event.type === "state_changed");
    // Attempt 1: base 1000 ms, equal jitter with random 0.5 gives 750 ms.
    expect(waiting).toMatchObject({
      reason: "closed with code 1006",
      nextAttemptInMilliseconds: 750,
    });

    vi.advanceTimersByTime(749);
    expect(scripted.sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(scripted.sockets).toHaveLength(2);

    const second = lastSocket(scripted.sockets);
    second.handlers.onOpen();
    second.handlers.onMessage(frameText(0));
    expect(tickerEvents().at(-1)?.isSnapshot).toBe(true);
  });

  it("grows the backoff on repeated failures and resets it after a healthy frame", () => {
    stream.start();
    const delays: (number | null)[] = [];
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      lastSocket(scripted.sockets).handlers.onClose(1006, "");
      const waiting = events.findLast((event) => event.type === "state_changed");
      delays.push(waiting?.type === "state_changed" ? waiting.nextAttemptInMilliseconds : null);
      vi.runOnlyPendingTimers();
    }
    expect(delays).toEqual([750, 1500, 3000, 6000]);

    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    socket.handlers.onMessage(frameText(0));
    socket.handlers.onClose(1006, "");
    const waiting = events.findLast((event) => event.type === "state_changed");
    expect(waiting).toMatchObject({ nextAttemptInMilliseconds: 750 });
  });

  it("abandons a socket that goes quiet and reconnects", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    socket.handlers.onMessage(frameText(0));

    vi.advanceTimersByTime(45_000);

    expect(socket.closedWith).toEqual({ code: 4000, reason: "client reconnecting" });
    expect(stream.state).toBe("waiting_to_reconnect");
  });

  it("abandons a socket that never opens", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    vi.advanceTimersByTime(10_000);

    expect(socket.closedWith?.code).toBe(4000);
    expect(stream.state).toBe("waiting_to_reconnect");
  });

  it("ignores callbacks from a socket it already abandoned", () => {
    stream.start();
    const first = lastSocket(scripted.sockets);
    first.handlers.onOpen();
    first.handlers.onClose(1006, "");
    vi.runOnlyPendingTimers();
    const second = lastSocket(scripted.sockets);
    second.handlers.onOpen();

    first.handlers.onMessage(frameText(0));
    first.handlers.onClose(1006, "");

    expect(tickerEvents()).toHaveLength(0);
    expect(stream.state).toBe("open");
  });

  it("stops cleanly: closes the socket, cancels timers and does not reconnect", () => {
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();

    stream.stop();

    expect(socket.closedWith).toEqual({ code: 1000, reason: "client stopping" });
    expect(stream.state).toBe("stopped");
    vi.advanceTimersByTime(120_000);
    expect(scripted.sockets).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps running when the event observer throws", () => {
    stream = new ImperialMarketStream({
      connector: scripted.connector,
      onEvent: () => {
        throw new Error("observer bug");
      },
    });
    stream.start();
    const socket = lastSocket(scripted.sockets);
    socket.handlers.onOpen();
    socket.handlers.onMessage(frameText(0));

    expect(stream.state).toBe("open");
  });
});
