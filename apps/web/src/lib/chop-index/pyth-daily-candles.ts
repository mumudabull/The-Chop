// File: apps/web/src/lib/chop-index/pyth-daily-candles.ts
// Purpose: reads daily candles from the Pyth Pro History API
// (GET {base}/history?symbol=&resolution=D&from=&to=, base https://pyth.dourolabs.app/v1/{channel}),
// the price source the owner planned for the CHOP Index (plan section 5.1). Pyth retired the free
// Benchmarks TradingView shim on 2026-08-26 and the History API needs a Pyth Pro API key since
// 2026-07-24, sent as a bearer token. Runs on the server only: the key and the request never reach the
// browser. Responses keep the TradingView history shape and are validated with zod before any number
// is trusted.

import { z } from "zod";
import type { DailyCandle } from "./daily-candles";

/**
 * Production base: the Pyth Pro History API on the fixed_rate@200ms channel, the channel Pyth's docs use
 * in their history examples. [Assumption] The channel only sets how often Pyth samples prices, which does
 * not change a daily candle's open, high, low or close. Overridable with CHOP_CANDLES_BASE_URL for tests.
 */
export const DEFAULT_PYTH_PRO_HISTORY_BASE_URL = "https://pyth.dourolabs.app/v1/fixed_rate@200ms";

/** Daily resolution in the History API's TradingView vocabulary. */
export const PYTH_DAILY_RESOLUTION = "D";

/** Abort a request that has not answered in this long, so one slow market cannot hold the page. */
export const PYTH_REQUEST_TIMEOUT_MILLISECONDS = 10_000;

const HISTORY_PATH = "/history";

/** UDF history response: parallel arrays on "ok", a status alone on "no_data", errmsg on "error". */
const tradingViewHistorySchema = z.discriminatedUnion("s", [
  z.object({
    s: z.literal("ok"),
    t: z.array(z.number()),
    o: z.array(z.number()),
    h: z.array(z.number()),
    l: z.array(z.number()),
    c: z.array(z.number()),
  }),
  z.object({ s: z.literal("no_data") }),
  z.object({ s: z.literal("error"), errmsg: z.string().optional() }),
]);

/** Raised for any transport, status or shape problem; the message is safe to log, not to show. */
export class CandleSourceError extends Error {
  public override readonly name = "CandleSourceError";
}

export type FetchImplementation = (url: string, init: RequestInit) => Promise<Response>;

export interface PythDailyCandleRequest {
  readonly pythSymbol: string;
  readonly fromUnixSeconds: number;
  readonly toUnixSeconds: number;
  readonly baseUrl?: string;
  /** Pyth Pro API key, sent as a bearer token. Required against Pyth itself; optional for a test base. */
  readonly apiKey?: string;
  /** Injected so the Next.js page can add its revalidation hint and tests can answer without a network. */
  readonly fetchImplementation?: FetchImplementation;
}

/** Validates a configured base URL: http or https origin with no credentials, query or fragment. */
export function resolveCandleSourceBaseUrl(rawBaseUrl: string | undefined): string {
  const trimmedBaseUrl = rawBaseUrl?.trim() ?? "";
  if (trimmedBaseUrl === "") {
    return DEFAULT_PYTH_PRO_HISTORY_BASE_URL;
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmedBaseUrl);
  } catch {
    throw new CandleSourceError(`CHOP_CANDLES_BASE_URL is not a URL: "${trimmedBaseUrl}"`);
  }
  if (
    (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") ||
    parsedUrl.username !== "" ||
    parsedUrl.password !== "" ||
    parsedUrl.search !== "" ||
    parsedUrl.hash !== ""
  ) {
    throw new CandleSourceError(
      `CHOP_CANDLES_BASE_URL must be a plain http(s) origin, got "${trimmedBaseUrl}"`,
    );
  }
  return parsedUrl.origin + parsedUrl.pathname.replace(/\/+$/, "");
}

export function buildPythHistoryUrl(request: PythDailyCandleRequest): string {
  const historyUrl = new URL(`${resolveCandleSourceBaseUrl(request.baseUrl)}${HISTORY_PATH}`);
  historyUrl.searchParams.set("symbol", request.pythSymbol);
  historyUrl.searchParams.set("resolution", PYTH_DAILY_RESOLUTION);
  historyUrl.searchParams.set("from", String(Math.floor(request.fromUnixSeconds)));
  historyUrl.searchParams.set("to", String(Math.floor(request.toUnixSeconds)));
  return historyUrl.toString();
}

/** Turns a parsed "ok" body into candles, rejecting arrays of unequal length. */
export function candlesFromTradingViewHistory(body: unknown, pythSymbol: string): DailyCandle[] {
  const parsedBody = tradingViewHistorySchema.safeParse(body);
  if (!parsedBody.success) {
    throw new CandleSourceError(`Unexpected candle response shape for ${pythSymbol}`);
  }
  const history = parsedBody.data;
  if (history.s === "no_data") {
    return [];
  }
  if (history.s === "error") {
    throw new CandleSourceError(
      `Candle source refused ${pythSymbol}: ${history.errmsg ?? "no message"}`,
    );
  }
  const candleCount = history.t.length;
  if (
    [history.o, history.h, history.l, history.c].some((series) => series.length !== candleCount)
  ) {
    throw new CandleSourceError(`Candle arrays for ${pythSymbol} have different lengths`);
  }
  const candles: DailyCandle[] = [];
  for (let candleIndex = 0; candleIndex < candleCount; candleIndex += 1) {
    candles.push({
      dayStartUnixSeconds: history.t[candleIndex] ?? Number.NaN,
      open: history.o[candleIndex] ?? Number.NaN,
      high: history.h[candleIndex] ?? Number.NaN,
      low: history.l[candleIndex] ?? Number.NaN,
      close: history.c[candleIndex] ?? Number.NaN,
    });
  }
  return candles;
}

export async function fetchPythDailyCandles(
  request: PythDailyCandleRequest,
): Promise<DailyCandle[]> {
  const fetchImplementation = request.fetchImplementation ?? fetch;
  const historyUrl = buildPythHistoryUrl(request);
  const apiKey = request.apiKey?.trim() ?? "";
  const isPythItself =
    new URL(historyUrl).origin === new URL(DEFAULT_PYTH_PRO_HISTORY_BASE_URL).origin;
  if (isPythItself && apiKey === "") {
    // Fail before the request: Pyth answers 401 without a key, and naming the variable helps whoever reads the log.
    throw new CandleSourceError(
      "CHOP_CANDLES_API_KEY is not set; the Pyth Pro History API needs a Pyth Pro API key",
    );
  }
  const requestHeaders: Record<string, string> = { accept: "application/json" };
  if (apiKey !== "") {
    requestHeaders["authorization"] = `Bearer ${apiKey}`;
  }
  let response: Response;
  try {
    response = await fetchImplementation(historyUrl, {
      headers: requestHeaders,
      signal: AbortSignal.timeout(PYTH_REQUEST_TIMEOUT_MILLISECONDS),
    });
  } catch (fetchError: unknown) {
    const detail = fetchError instanceof Error ? fetchError.message : String(fetchError);
    throw new CandleSourceError(
      `Could not reach the candle source for ${request.pythSymbol}: ${detail}`,
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new CandleSourceError(
      `Candle source refused the API key (${String(response.status)}) for ${request.pythSymbol}; check CHOP_CANDLES_API_KEY`,
    );
  }
  if (!response.ok) {
    throw new CandleSourceError(
      `Candle source answered ${String(response.status)} for ${request.pythSymbol}`,
    );
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new CandleSourceError(`Candle source sent invalid JSON for ${request.pythSymbol}`);
  }
  return candlesFromTradingViewHistory(body, request.pythSymbol);
}
