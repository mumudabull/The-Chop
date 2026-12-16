// File: apps/web/src/lib/chop-index/pyth-daily-candles.test.ts
// Purpose: checks the Pyth Pro History API candle reader: request URL, bearer key, response validation,
// and that missing keys, transport and shape problems surface as CandleSourceError rather than bad numbers.

import { describe, expect, it } from "vitest";
import {
  buildPythHistoryUrl,
  CandleSourceError,
  candlesFromTradingViewHistory,
  DEFAULT_PYTH_PRO_HISTORY_BASE_URL,
  fetchPythDailyCandles,
  resolveCandleSourceBaseUrl,
} from "./pyth-daily-candles";

const OK_BODY = {
  s: "ok",
  t: [1_767_225_600, 1_767_312_000],
  o: [100, 101],
  h: [102, 103],
  l: [99, 100],
  c: [101, 102],
  v: [0, 0],
};

describe("buildPythHistoryUrl", () => {
  it("asks for daily candles for the symbol and window", () => {
    const historyUrl = new URL(
      buildPythHistoryUrl({
        pythSymbol: "Equity.US.SPY/USD",
        fromUnixSeconds: 1000.7,
        toUnixSeconds: 2000,
      }),
    );
    expect(historyUrl.origin).toBe("https://pyth.dourolabs.app");
    expect(historyUrl.pathname).toBe("/v1/fixed_rate@200ms/history");
    expect(historyUrl.searchParams.get("symbol")).toBe("Equity.US.SPY/USD");
    expect(historyUrl.searchParams.get("resolution")).toBe("D");
    expect(historyUrl.searchParams.get("from")).toBe("1000");
    expect(historyUrl.searchParams.get("to")).toBe("2000");
  });
});

describe("resolveCandleSourceBaseUrl", () => {
  it("defaults to Pyth and strips a trailing slash", () => {
    expect(resolveCandleSourceBaseUrl(undefined)).toBe(DEFAULT_PYTH_PRO_HISTORY_BASE_URL);
    expect(resolveCandleSourceBaseUrl(" http://127.0.0.1:8800/ ")).toBe("http://127.0.0.1:8800");
  });

  it.each([
    "ftp://example.com",
    "https://user:secret@example.com",
    "https://example.com?x=1",
    "nope",
  ])("refuses %s", (badUrl) => {
    expect(() => resolveCandleSourceBaseUrl(badUrl)).toThrow(CandleSourceError);
  });
});

describe("candlesFromTradingViewHistory", () => {
  it("reads parallel arrays into candles", () => {
    expect(candlesFromTradingViewHistory(OK_BODY, "Crypto.BTC/USD")).toEqual([
      { dayStartUnixSeconds: 1_767_225_600, open: 100, high: 102, low: 99, close: 101 },
      { dayStartUnixSeconds: 1_767_312_000, open: 101, high: 103, low: 100, close: 102 },
    ]);
  });

  it("returns no candles for no_data", () => {
    expect(candlesFromTradingViewHistory({ s: "no_data" }, "Crypto.BTC/USD")).toEqual([]);
  });

  it.each([
    { s: "error", errmsg: "unknown symbol" },
    { ...OK_BODY, c: [101] },
    { s: "ok", t: ["x"], o: [1], h: [1], l: [1], c: [1] },
    "not json object",
  ])("rejects %o", (badBody) => {
    expect(() => candlesFromTradingViewHistory(badBody, "Crypto.BTC/USD")).toThrow(
      CandleSourceError,
    );
  });
});

describe("fetchPythDailyCandles", () => {
  const request = {
    pythSymbol: "Crypto.BTC/USD",
    fromUnixSeconds: 0,
    toUnixSeconds: 1,
    apiKey: "test-pyth-pro-key",
  };

  it("returns candles from a 200 response and sends the key as a bearer token", async () => {
    const sentHeaders: Record<string, string>[] = [];
    const candles = await fetchPythDailyCandles({
      ...request,
      fetchImplementation: (_url, init) => {
        sentHeaders.push(init.headers as Record<string, string>);
        return Promise.resolve(Response.json(OK_BODY));
      },
    });
    expect(candles).toHaveLength(2);
    expect(sentHeaders[0]?.["authorization"]).toBe("Bearer test-pyth-pro-key");
  });

  it("refuses to call Pyth without a key, and names the variable", async () => {
    let requestCount = 0;
    const missingKeyRequest = fetchPythDailyCandles({
      pythSymbol: "Crypto.BTC/USD",
      fromUnixSeconds: 0,
      toUnixSeconds: 1,
      fetchImplementation: () => {
        requestCount += 1;
        return Promise.resolve(Response.json(OK_BODY));
      },
    });
    await expect(missingKeyRequest).rejects.toThrow(/CHOP_CANDLES_API_KEY/);
    expect(requestCount).toBe(0);
  });

  it("lets a test base run without a key", async () => {
    const candles = await fetchPythDailyCandles({
      pythSymbol: "Crypto.BTC/USD",
      fromUnixSeconds: 0,
      toUnixSeconds: 1,
      baseUrl: "http://127.0.0.1:8806/v1/fixed_rate@200ms",
      fetchImplementation: () => Promise.resolve(Response.json(OK_BODY)),
    });
    expect(candles).toHaveLength(2);
  });

  it("says when Pyth refuses the key", async () => {
    await expect(
      fetchPythDailyCandles({
        ...request,
        fetchImplementation: () => Promise.resolve(new Response("no", { status: 401 })),
      }),
    ).rejects.toThrow(/refused the API key/);
  });

  it("maps a non-200 status, a network failure and invalid JSON to CandleSourceError", async () => {
    await expect(
      fetchPythDailyCandles({
        ...request,
        fetchImplementation: () => Promise.resolve(new Response("busy", { status: 429 })),
      }),
    ).rejects.toThrow(CandleSourceError);
    await expect(
      fetchPythDailyCandles({
        ...request,
        fetchImplementation: () => Promise.reject(new TypeError("fetch failed")),
      }),
    ).rejects.toThrow(CandleSourceError);
    await expect(
      fetchPythDailyCandles({
        ...request,
        fetchImplementation: () => Promise.resolve(new Response("<html>", { status: 200 })),
      }),
    ).rejects.toThrow(CandleSourceError);
  });
});
