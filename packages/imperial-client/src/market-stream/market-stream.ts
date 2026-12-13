// File: packages/imperial-client/src/market-stream/market-stream.ts
// Purpose: ImperialMarketStream, a self-healing subscriber to Imperial's public market-data WebSocket
// (wss://api.imperial.trade/ws/market). It subscribes to Armada tickers (mark price, 24h change, best bid and ask
// for every listed market), validates each frame, and reconnects with jittered backoff when the socket closes,
// errors, or goes quiet. The stream is unauthenticated and outside Imperial's request rate limit, which is why
// chop-api prefers it to polling REST for prices.
//
// [Assumption] The WebSocket path is `/ws/market` at the API origin, not under `/api/v1`. The spec's prose names
// "GET /ws/market" without a prefix; a live check on 2026-12-13 answered 101 at /ws/market and 404 at
// /api/v1/ws/market.

import { z } from "zod";
import { IMPERIAL_PRODUCTION_BASE_URL } from "../client.js";
import {
  armadaTickerWireSchema,
  armadaTickersFrameSchema,
  errorFrameSchema,
  frameTypeSchema,
  marketStreamMessages,
  toArmadaTicker,
  type ArmadaTicker,
} from "./market-stream-frames.js";

export const MARKET_STREAM_PATH = "/ws/market";

/** Callbacks a connection reports through. Each connection gets its own set, so stale sockets can be ignored. */
export interface MarketStreamConnectionHandlers {
  onOpen(): void;
  onMessage(text: string): void;
  onClose(code: number, reason: string): void;
  onError(message: string): void;
}

/** The two operations the stream needs from a socket. */
export interface MarketStreamConnection {
  send(text: string): void;
  close(code: number, reason: string): void;
}

/** Opens a socket. Injected in tests; defaults to Node's built-in WebSocket (stable since Node 22.4). */
export type MarketStreamConnector = (
  url: URL,
  handlers: MarketStreamConnectionHandlers,
) => MarketStreamConnection;

export type MarketStreamState = "idle" | "connecting" | "open" | "waiting_to_reconnect" | "stopped";

/** Events for the owner (chop-api). None carries prices beyond tickers, and none carries secrets. */
export type MarketStreamEvent =
  | {
      readonly type: "tickers";
      readonly tickers: readonly ArmadaTicker[];
      readonly removedSymbols: readonly string[];
      /**
       * True for the first frame after each subscribe: Imperial pushes the full current set then, so the owner
       * should replace its view rather than merge (markets absent from a snapshot are no longer streamed).
       */
      readonly isSnapshot: boolean;
      readonly receivedAtMilliseconds: number;
    }
  | { readonly type: "heartbeat"; readonly receivedAtMilliseconds: number }
  | {
      readonly type: "state_changed";
      readonly state: MarketStreamState;
      /** Why the state changed (for logs), for example "closed with code 1006". */
      readonly reason: string | null;
      readonly reconnectAttempt: number;
      readonly nextAttemptInMilliseconds: number | null;
    }
  | {
      readonly type: "frame_rejected";
      readonly frameType: string | null;
      /** Validation summary. Contains field paths and expectations only. */
      readonly issue: string;
    }
  | {
      readonly type: "server_error";
      readonly code: string | null;
      readonly message: string | null;
    };

export interface ImperialMarketStreamOptions {
  /** API origin (https). Converted to wss. Defaults to IMPERIAL_PRODUCTION_BASE_URL. */
  readonly baseUrl?: string;
  /** Markets to subscribe to; null or omitted subscribes to every listed market. */
  readonly symbols?: readonly string[] | null;
  readonly onEvent: (event: MarketStreamEvent) => void;
  readonly connector?: MarketStreamConnector;
  /** Application-level ping cadence. Imperial allows 120 client messages a minute per connection. */
  readonly pingIntervalMilliseconds?: number;
  /** Reconnect when nothing (not even a pong) has arrived for this long. */
  readonly staleAfterMilliseconds?: number;
  /** Give up on a socket that has not opened within this long. */
  readonly connectTimeoutMilliseconds?: number;
  readonly reconnectBaseDelayMilliseconds?: number;
  readonly reconnectMaxDelayMilliseconds?: number;
  /** Frames larger than this are dropped unparsed. The all-markets snapshot is about 50 KB. */
  readonly maxFrameCharacters?: number;
  readonly now?: () => number;
  readonly random?: () => number;
}

/** Timing and size limits of one stream; every value must be a positive finite number. */
export interface MarketStreamTimings {
  readonly pingIntervalMilliseconds: number;
  readonly staleAfterMilliseconds: number;
  readonly connectTimeoutMilliseconds: number;
  readonly reconnectBaseDelayMilliseconds: number;
  readonly reconnectMaxDelayMilliseconds: number;
  readonly maxFrameCharacters: number;
}

export const DEFAULT_MARKET_STREAM_TIMINGS: MarketStreamTimings = {
  pingIntervalMilliseconds: 20_000,
  staleAfterMilliseconds: 45_000,
  connectTimeoutMilliseconds: 10_000,
  reconnectBaseDelayMilliseconds: 1_000,
  reconnectMaxDelayMilliseconds: 30_000,
  maxFrameCharacters: 4 * 1024 * 1024,
};

/** Client close codes: 1000 for a deliberate stop, 4000 (application range) when the client abandons a socket. */
const NORMAL_CLOSE_CODE = 1000;
const ABANDON_CLOSE_CODE = 4000;

/** Builds `wss://host/ws/market` from an https API origin (or `ws://` for a loopback http origin in tests). */
export function buildMarketStreamUrl(baseUrl: string): URL {
  const origin = new URL(baseUrl);
  if (origin.protocol !== "https:" && origin.protocol !== "http:") {
    throw new TypeError("Imperial base URL must be http(s)");
  }
  const url = new URL(MARKET_STREAM_PATH, origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  return url;
}

/** Default connector over Node's global WebSocket. */
export const nodeWebSocketConnector: MarketStreamConnector = (url, handlers) => {
  const socket = new WebSocket(url);
  socket.addEventListener("open", () => {
    handlers.onOpen();
  });
  socket.addEventListener("message", (event) => {
    const data: unknown = event.data;
    if (typeof data === "string") {
      handlers.onMessage(data);
    } else {
      handlers.onError("received a binary frame; the market stream sends JSON text");
    }
  });
  socket.addEventListener("error", () => {
    // The browser-compatible API does not expose error details; the close event that follows carries the code.
    handlers.onError("socket error");
  });
  socket.addEventListener("close", (event) => {
    handlers.onClose(event.code, event.reason);
  });
  return {
    send: (text) => {
      socket.send(text);
    },
    close: (code, reason) => {
      socket.close(code, reason);
    },
  };
};

export class ImperialMarketStream {
  private readonly url: URL;
  private readonly symbols: readonly string[] | null;
  private readonly onEvent: (event: MarketStreamEvent) => void;
  private readonly connector: MarketStreamConnector;
  private readonly timings: MarketStreamTimings;
  private readonly now: () => number;
  private readonly random: () => number;

  private currentState: MarketStreamState = "idle";
  /** Incremented for every new socket and on stop; callbacks from an older socket compare and bail out. */
  private generation = 0;
  private connection: MarketStreamConnection | null = null;
  private reconnectAttempt = 0;
  private awaitingSnapshot = false;
  private lastMessageAt: number | null = null;

  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: ImperialMarketStreamOptions) {
    this.url = buildMarketStreamUrl(options.baseUrl ?? IMPERIAL_PRODUCTION_BASE_URL);
    this.symbols = options.symbols ?? null;
    this.onEvent = options.onEvent;
    this.connector = options.connector ?? nodeWebSocketConnector;
    this.timings = {
      pingIntervalMilliseconds:
        options.pingIntervalMilliseconds ?? DEFAULT_MARKET_STREAM_TIMINGS.pingIntervalMilliseconds,
      staleAfterMilliseconds:
        options.staleAfterMilliseconds ?? DEFAULT_MARKET_STREAM_TIMINGS.staleAfterMilliseconds,
      connectTimeoutMilliseconds:
        options.connectTimeoutMilliseconds ??
        DEFAULT_MARKET_STREAM_TIMINGS.connectTimeoutMilliseconds,
      reconnectBaseDelayMilliseconds:
        options.reconnectBaseDelayMilliseconds ??
        DEFAULT_MARKET_STREAM_TIMINGS.reconnectBaseDelayMilliseconds,
      reconnectMaxDelayMilliseconds:
        options.reconnectMaxDelayMilliseconds ??
        DEFAULT_MARKET_STREAM_TIMINGS.reconnectMaxDelayMilliseconds,
      maxFrameCharacters:
        options.maxFrameCharacters ?? DEFAULT_MARKET_STREAM_TIMINGS.maxFrameCharacters,
    };
    for (const [name, value] of Object.entries(this.timings)) {
      if (!Number.isFinite(value) || value <= 0) {
        throw new RangeError(`${name} must be a positive finite number`);
      }
    }
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
  }

  get state(): MarketStreamState {
    return this.currentState;
  }

  /** When the last frame of any kind (tickers, pong, error) arrived on the current socket, or null. */
  get lastMessageAtMilliseconds(): number | null {
    return this.lastMessageAt;
  }

  /** Opens the stream. Idempotent while running; a stopped stream can be started again. */
  start(): void {
    if (this.currentState !== "idle" && this.currentState !== "stopped") {
      return;
    }
    this.reconnectAttempt = 0;
    this.connect();
  }

  /** Closes the socket and cancels every timer. No events fire after stop() returns, except the state change. */
  stop(): void {
    if (this.currentState === "stopped" || this.currentState === "idle") {
      this.currentState = "stopped";
      return;
    }
    this.generation += 1;
    this.clearTimers();
    this.closeConnection(NORMAL_CLOSE_CODE, "client stopping");
    this.setState("stopped", "stopped by owner", null);
  }

  private connect(): void {
    this.generation += 1;
    const generation = this.generation;
    this.awaitingSnapshot = false;
    this.lastMessageAt = null;
    this.setState("connecting", null, null);

    this.connectTimer = setTimeout(() => {
      if (generation === this.generation) {
        this.abandon(`no open within ${this.timings.connectTimeoutMilliseconds} ms`);
      }
    }, this.timings.connectTimeoutMilliseconds);

    try {
      const connection = this.connector(this.url, {
        onOpen: () => {
          if (generation === this.generation) {
            this.handleOpen();
          }
        },
        onMessage: (text) => {
          if (generation === this.generation) {
            this.handleMessage(text);
          }
        },
        onClose: (code, reason) => {
          if (generation === this.generation) {
            this.connection = null;
            this.abandon(`closed with code ${code}${reason === "" ? "" : ` (${reason})`}`);
          }
        },
        onError: (message) => {
          if (generation === this.generation) {
            this.abandon(message);
          }
        },
      });
      if (generation === this.generation) {
        this.connection = connection;
      } else {
        // The connector reported a failure synchronously and a reconnect is already scheduled.
        try {
          connection.close(ABANDON_CLOSE_CODE, "client reconnecting");
        } catch {
          // Discarded socket; nothing else to do.
        }
      }
    } catch (connectError: unknown) {
      this.abandon(
        `could not open socket: ${connectError instanceof Error ? connectError.message : String(connectError)}`,
      );
    }
  }

  private handleOpen(): void {
    this.clearTimer("connect");
    this.setState("open", null, null);
    this.awaitingSnapshot = true;
    this.armStaleTimer();
    if (!this.send(marketStreamMessages.subscribeArmadaTickers(this.symbols))) {
      return;
    }
    this.pingTimer = setInterval(() => {
      this.send(marketStreamMessages.ping());
    }, this.timings.pingIntervalMilliseconds);
  }

  private handleMessage(text: string): void {
    const receivedAt = this.now();
    this.lastMessageAt = receivedAt;
    this.armStaleTimer();

    if (text.length > this.timings.maxFrameCharacters) {
      this.emit({
        type: "frame_rejected",
        frameType: null,
        issue: `frame of ${text.length} characters exceeds the ${this.timings.maxFrameCharacters} limit`,
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.emit({ type: "frame_rejected", frameType: null, issue: "frame is not valid JSON" });
      return;
    }

    const typed = frameTypeSchema.safeParse(parsed);
    if (!typed.success) {
      this.emit({ type: "frame_rejected", frameType: null, issue: "frame has no string `type`" });
      return;
    }

    switch (typed.data.type) {
      case "armada_tickers":
        this.handleTickersFrame(parsed, receivedAt);
        return;
      case "pong":
        this.emit({ type: "heartbeat", receivedAtMilliseconds: receivedAt });
        return;
      case "error": {
        const frame = errorFrameSchema.safeParse(parsed);
        this.emit({
          type: "server_error",
          code: frame.success ? (frame.data.code ?? null) : null,
          message: frame.success ? (frame.data.message ?? null) : null,
        });
        return;
      }
      default:
        // Other subscriptions' frames, or new frame types Imperial adds; not consumed here.
        return;
    }
  }

  private handleTickersFrame(parsed: unknown, receivedAt: number): void {
    const frame = armadaTickersFrameSchema.safeParse(parsed);
    if (!frame.success) {
      this.emit({
        type: "frame_rejected",
        frameType: "armada_tickers",
        issue: z.prettifyError(frame.error),
      });
      return;
    }

    const tickers: ArmadaTicker[] = [];
    let rejectedCount = 0;
    let firstIssue: string | null = null;
    for (const entry of frame.data.tickers) {
      const ticker = armadaTickerWireSchema.safeParse(entry);
      if (ticker.success) {
        tickers.push(toArmadaTicker(ticker.data));
      } else {
        rejectedCount += 1;
        firstIssue ??= z.prettifyError(ticker.error);
      }
    }
    if (rejectedCount > 0) {
      this.emit({
        type: "frame_rejected",
        frameType: "armada_tickers",
        issue: `${rejectedCount} ticker(s) failed validation; first: ${firstIssue ?? "unknown"}`,
      });
    }

    const isSnapshot = this.awaitingSnapshot;
    this.awaitingSnapshot = false;
    // A valid data frame means the connection is healthy, so the next failure starts backoff from the beginning.
    this.reconnectAttempt = 0;
    this.emit({
      type: "tickers",
      tickers,
      removedSymbols: frame.data.removed ?? [],
      isSnapshot,
      receivedAtMilliseconds: receivedAt,
    });
  }

  /** Sends on the current socket; a send failure abandons it. Returns whether the send succeeded. */
  private send(text: string): boolean {
    const connection = this.connection;
    if (connection === null) {
      return false;
    }
    try {
      connection.send(text);
      return true;
    } catch (sendError: unknown) {
      this.abandon(
        `send failed: ${sendError instanceof Error ? sendError.message : String(sendError)}`,
      );
      return false;
    }
  }

  /** Drops the current socket (if any) and schedules a reconnect with backoff. */
  private abandon(reason: string): void {
    if (this.currentState === "stopped") {
      return;
    }
    this.generation += 1;
    this.clearTimers();
    this.closeConnection(ABANDON_CLOSE_CODE, "client reconnecting");

    this.reconnectAttempt += 1;
    const delay = this.reconnectDelay(this.reconnectAttempt);
    this.setState("waiting_to_reconnect", reason, delay);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  /**
   * "Equal jitter" backoff: half of the capped exponential delay is fixed and half is random. A floor keeps a
   * flapping endpoint from being hammered, and the jitter spreads reconnects when Imperial restarts. Imperial allows
   * 120 new /ws connections a minute per address (burst 32), far above what this produces.
   */
  private reconnectDelay(attempt: number): number {
    const exponential = Math.min(
      this.timings.reconnectMaxDelayMilliseconds,
      this.timings.reconnectBaseDelayMilliseconds * 2 ** Math.min(attempt - 1, 30),
    );
    return Math.round(exponential / 2 + this.random() * (exponential / 2));
  }

  private armStaleTimer(): void {
    this.clearTimer("stale");
    const generation = this.generation;
    this.staleTimer = setTimeout(() => {
      if (generation === this.generation) {
        this.abandon(`no frame for ${this.timings.staleAfterMilliseconds} ms`);
      }
    }, this.timings.staleAfterMilliseconds);
  }

  private closeConnection(code: number, reason: string): void {
    const connection = this.connection;
    this.connection = null;
    if (connection === null) {
      return;
    }
    try {
      connection.close(code, reason);
    } catch {
      // Closing a socket that never opened can throw; it is being discarded either way.
    }
  }

  private clearTimer(which: "connect" | "reconnect" | "stale" | "ping"): void {
    switch (which) {
      case "connect":
        if (this.connectTimer !== null) {
          clearTimeout(this.connectTimer);
          this.connectTimer = null;
        }
        return;
      case "reconnect":
        if (this.reconnectTimer !== null) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        return;
      case "stale":
        if (this.staleTimer !== null) {
          clearTimeout(this.staleTimer);
          this.staleTimer = null;
        }
        return;
      case "ping":
        if (this.pingTimer !== null) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        return;
    }
  }

  private clearTimers(): void {
    this.clearTimer("connect");
    this.clearTimer("reconnect");
    this.clearTimer("stale");
    this.clearTimer("ping");
  }

  private setState(
    state: MarketStreamState,
    reason: string | null,
    nextAttemptInMilliseconds: number | null,
  ): void {
    this.currentState = state;
    this.emit({
      type: "state_changed",
      state,
      reason,
      reconnectAttempt: this.reconnectAttempt,
      nextAttemptInMilliseconds,
    });
  }

  /** Observer exceptions must never break the socket loop. */
  private emit(event: MarketStreamEvent): void {
    try {
      this.onEvent(event);
    } catch {
      // Ignored by design; the owner is responsible for its own error handling.
    }
  }
}
