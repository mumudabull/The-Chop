// File: packages/imperial-client/src/market-stream/market-stream-frames.ts
// Purpose: runtime validation of the frames Imperial pushes on its public market-data WebSocket (/ws/market) and
// the messages chop-api sends on it. The OpenAPI spec describes these frames in prose only (info.description,
// "WebSockets"), not as schemas, so there is no generated type to tie them to; every field below is an
// [Assumption] taken from that prose and checked against live frames recorded on 2026-12-13.

import { z } from "zod";

/**
 * One entry of an `armada_tickers` frame. Prose: `{ "symbol", "mark_price": <f64>, "daily_price_change_pct":
 * <f64|null>, "best_bid": <f64|null>, "best_ask": <f64|null>, "observed_at_unix_ms": <i64> }`. A null bid or ask
 * means "no book held for that side right now", not an empty side.
 */
export const armadaTickerWireSchema = z.object({
  symbol: z.string().min(1),
  mark_price: z.number(),
  daily_price_change_pct: z.number().nullable(),
  best_bid: z.number().nullable(),
  best_ask: z.number().nullable(),
  observed_at_unix_ms: z.number().int().nonnegative(),
});

/**
 * The `armada_tickers` frame envelope. Tickers are kept as unknown here and validated one by one, so a single bad
 * entry is dropped instead of discarding the whole frame. `removed` names markets that are no longer live.
 */
export const armadaTickersFrameSchema = z.object({
  type: z.literal("armada_tickers"),
  tickers: z.array(z.unknown()),
  removed: z.array(z.string().min(1)).optional(),
});

/** `{ "type": "pong" }`, the answer to an application-level `{ "type": "ping" }`. */
export const pongFrameSchema = z.object({ type: z.literal("pong") });

/**
 * Error frames. The prose documents `{ "type": "error", "code": ..., ... }` for `/ws` (for example
 * `subscribe_rate_limited` with `retryAfterSeconds`); /ws/market is assumed to use the same envelope.
 */
export const errorFrameSchema = z.object({
  type: z.literal("error"),
  code: z.string().optional(),
  message: z.string().optional(),
  retryAfterSeconds: z.number().nonnegative().optional(),
});

/** Only the `type` discriminator, to route a frame before validating its body. */
export const frameTypeSchema = z.object({ type: z.string() });

/** A ticker in the client's own naming, with Imperial's units unchanged (USD prices, signed percent). */
export interface ArmadaTicker {
  readonly symbol: string;
  readonly markPrice: number;
  readonly dailyPriceChangePercent: number | null;
  readonly bestBid: number | null;
  readonly bestAsk: number | null;
  /** When Imperial observed these values, Unix milliseconds on Imperial's clock. */
  readonly observedAtMilliseconds: number;
}

export function toArmadaTicker(wire: z.infer<typeof armadaTickerWireSchema>): ArmadaTicker {
  return {
    symbol: wire.symbol,
    markPrice: wire.mark_price,
    dailyPriceChangePercent: wire.daily_price_change_pct,
    bestBid: wire.best_bid,
    bestAsk: wire.best_ask,
    observedAtMilliseconds: wire.observed_at_unix_ms,
  };
}

/** Messages chop-api sends. Built in one place so their shape matches the prose exactly. */
export const marketStreamMessages = {
  /** Every listed market when `symbols` is omitted; otherwise the named markets (replaces the set). */
  subscribeArmadaTickers(symbols: readonly string[] | null): string {
    return JSON.stringify(
      symbols === null
        ? { type: "subscribe_armada_tickers" }
        : { type: "subscribe_armada_tickers", symbols },
    );
  },
  ping(): string {
    return JSON.stringify({ type: "ping" });
  },
} as const;
