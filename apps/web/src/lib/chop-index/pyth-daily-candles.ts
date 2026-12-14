// File: apps/web/src/lib/chop-index/pyth-daily-candles.ts
// Purpose: reads daily candles from Pyth Benchmarks' TradingView-compatible history endpoint
// (GET {base}/v1/shims/tradingview/history?symbol=&resolution=1D&from=&to=), the price source the owner
// planned for the CHOP Index (plan section 5.1). Responses are validated with zod before any number is
// trusted. Runs on the server only: the browser never calls Pyth.

import { z } from "zod";
import type { DailyCandle } from "./daily-candles";

/** Production origin. Overridable with CHOP_CANDLES_BASE_URL for tests that serve recorded candles. */
export const DEFAULT_PYTH_BENCHMARKS_BASE_URL = "https://benchmarks.pyth.network";

/** Abort a request that has not answered in this long, so one slow market cannot hold the page. */
export const PYTH_REQUEST_TIMEOUT_MILLISECONDS = 10_000;

const TRADINGVIEW_HISTORY_PATH = "/v1/shims/tradingview/history";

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
  /** Injected so the Next.js page can add its revalidation hint and tests can answer without a network. */
  readonly fetchImplementation?: FetchImplementation;
}

/** Validates a configured base URL: http or https origin with no credentials, query or fragment. */
export function resolveCandleSourceBaseUrl(rawBaseUrl: string | undefined): string {
  const trimmedBaseUrl = rawBaseUrl?.trim() ?? "";
  if (trimmedBaseUrl === "") {
    return DEFAULT_PYTH_BENCHMARKS_BASE_URL;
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
  const historyUrl = new URL(
    `${resolveCandleSourceBaseUrl(request.baseUrl)}${TRADINGVIEW_HISTORY_PATH}`,
  );
  historyUrl.searchParams.set("symbol", request.pythSymbol);
  historyUrl.searchParams.set("resolution", "1D");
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
  let response: Response;
  try {
    response = await fetchImplementation(historyUrl, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(PYTH_REQUEST_TIMEOUT_MILLISECONDS),
    });
  } catch (fetchError: unknown) {
    const detail = fetchError instanceof Error ? fetchError.message : String(fetchError);
    throw new CandleSourceError(
      `Could not reach the candle source for ${request.pythSymbol}: ${detail}`,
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
