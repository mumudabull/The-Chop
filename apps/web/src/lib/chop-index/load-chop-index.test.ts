// File: apps/web/src/lib/chop-index/load-chop-index.test.ts
// Purpose: checks the end-to-end CHOP Index snapshot: per-market readings, grades, live preview, basket
// averages, the half-and-half headline, and that one failing market blanks only its basket and the headline.

import { describe, expect, it } from "vitest";
import {
  buildChopMarketReading,
  checkDailyContinuity,
  CONTINUOUS_HISTORY_DAYS,
  MISSING_DAY_REASON,
} from "./chop-market-reading";
import { CHOP_INDEX_MARKETS } from "./chop-index-markets";
import { loadChopIndex } from "./load-chop-index";
import { CandleSourceError } from "./pyth-daily-candles";
import { dayStartAt, sidewaysCandles, straightLineCandles } from "./test-support/candle-builders";

const NOW_UNIX_SECONDS = dayStartAt(40) + 6 * 3600;

describe("buildChopMarketReading", () => {
  const bitcoin = CHOP_INDEX_MARKETS[0];
  if (bitcoin === undefined) {
    throw new Error("Index markets are missing");
  }

  it("reads the latest finished day, 30 days of history and today's preview", () => {
    const result = buildChopMarketReading(bitcoin, sidewaysCandles(41), NOW_UNIX_SECONDS);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") {
      return;
    }
    expect(result.reading.latestDay.dayStartUnixSeconds).toBe(dayStartAt(39));
    expect(result.reading.latestDay.grade).toBe("A");
    expect(result.reading.latestDay.regime).toBe("snibbu");
    expect(result.reading.historyDays).toHaveLength(26);
    expect(result.reading.preview?.dayStartUnixSeconds).toBe(dayStartAt(40));
    expect(result.reading.preview?.grade).toBe("A");
  });

  it("says why a market with too little history has no score", () => {
    const result = buildChopMarketReading(bitcoin, sidewaysCandles(10), NOW_UNIX_SECONDS);
    expect(result.status).toBe("unavailable");
  });

  it("refuses a crypto market with a missing day inside the scored span", () => {
    const candles = sidewaysCandles(41).filter(
      (candle) => candle.dayStartUnixSeconds !== dayStartAt(30),
    );
    const result = buildChopMarketReading(bitcoin, candles, NOW_UNIX_SECONDS);
    expect(result).toEqual({ status: "unavailable", market: bitcoin, reason: MISSING_DAY_REASON });
  });

  it("refuses a crypto market whose newest finished day is not yesterday", () => {
    const result = buildChopMarketReading(bitcoin, sidewaysCandles(39), NOW_UNIX_SECONDS);
    expect(result.status).toBe("unavailable");
  });

  it("still scores a stock market that skips days", () => {
    const spy = CHOP_INDEX_MARKETS.find((market) => market.symbol === "SPY");
    if (spy === undefined) {
      throw new Error("SPY is missing from the index markets");
    }
    const candles = sidewaysCandles(41).filter(
      (candle) => candle.dayStartUnixSeconds !== dayStartAt(30),
    );
    expect(buildChopMarketReading(spy, candles, NOW_UNIX_SECONDS).status).toBe("ready");
  });
});

describe("checkDailyContinuity", () => {
  const gapDayIndex = 5;
  const lastDayIndex = gapDayIndex + CONTINUOUS_HISTORY_DAYS;
  const nowAfterLastDay = dayStartAt(lastDayIndex + 1) + 3600;

  it("keeps only the candles after a gap older than the scored span", () => {
    const candles = sidewaysCandles(lastDayIndex + 1).filter(
      (candle) => candle.dayStartUnixSeconds !== dayStartAt(gapDayIndex),
    );
    const result = checkDailyContinuity(candles, nowAfterLastDay);
    expect(result.status).toBe("continuous");
    if (result.status !== "continuous") {
      return;
    }
    expect(result.finishedCandles).toHaveLength(CONTINUOUS_HISTORY_DAYS);
    expect(result.finishedCandles[0]?.dayStartUnixSeconds).toBe(dayStartAt(gapDayIndex + 1));
  });

  it("refuses a gap one day inside the scored span", () => {
    const candles = sidewaysCandles(lastDayIndex + 1).filter(
      (candle) => candle.dayStartUnixSeconds !== dayStartAt(gapDayIndex + 1),
    );
    expect(checkDailyContinuity(candles, nowAfterLastDay).status).toBe("missing-recent-day");
  });

  it("keeps a short series with no gap for the minimum-history check to judge", () => {
    const result = checkDailyContinuity(sidewaysCandles(20), dayStartAt(20) + 60);
    expect(result.status).toBe("continuous");
  });
});

describe("loadChopIndex", () => {
  it("averages each basket and weights the headline half and half", async () => {
    const snapshot = await loadChopIndex({
      nowUnixSeconds: NOW_UNIX_SECONDS,
      fetchDailyCandles: (market) =>
        Promise.resolve(
          market.basket === "crypto" ? sidewaysCandles(41) : straightLineCandles(41, 1),
        ),
    });
    const [cryptoBasket, stocksBasket] = snapshot.baskets;
    expect(cryptoBasket?.score).toBeCloseTo(100, 8);
    expect(cryptoBasket?.grade).toBe("A");
    const straightLineScore = (100 * Math.log10(14 / 13)) / Math.log10(14);
    expect(stocksBasket?.score).toBeCloseTo(straightLineScore, 8);
    expect(stocksBasket?.grade).toBe("D");
    expect(snapshot.headline.score).toBeCloseTo((100 + straightLineScore) / 2, 8);
    expect(snapshot.headline.grade).toBe("B");
    expect(snapshot.markets.map((result) => result.status)).toEqual(Array(7).fill("ready"));
  });

  it("blanks only the failing market's basket and the headline", async () => {
    const reportedFailures: string[] = [];
    const snapshot = await loadChopIndex({
      nowUnixSeconds: NOW_UNIX_SECONDS,
      fetchDailyCandles: (market) =>
        market.symbol === "NVDA"
          ? Promise.reject(new CandleSourceError("timeout"))
          : Promise.resolve(sidewaysCandles(41)),
      onMarketError: (market) => reportedFailures.push(market.symbol),
    });
    expect(reportedFailures).toEqual(["NVDA"]);
    expect(snapshot.baskets[0]?.score).toBeCloseTo(100, 8);
    expect(snapshot.baskets[1]?.score).toBeNull();
    expect(snapshot.baskets[1]?.missingSymbols).toEqual(["NVDA"]);
    expect(snapshot.headline.score).toBeNull();
    const nvidiaResult = snapshot.markets.find(
      (result) => result.status === "unavailable" && result.market.symbol === "NVDA",
    );
    expect(nvidiaResult?.status).toBe("unavailable");
  });

  it("asks the default source for about a year of history ending now", async () => {
    const requestedUrls: string[] = [];
    await loadChopIndex({
      nowUnixSeconds: NOW_UNIX_SECONDS,
      candleSourceBaseUrl: "http://127.0.0.1:9",
      fetchImplementation: (url) => {
        requestedUrls.push(url);
        return Promise.resolve(Response.json({ s: "no_data" }));
      },
    });
    expect(requestedUrls).toHaveLength(7);
    const firstUrl = new URL(requestedUrls[0] ?? "");
    expect(firstUrl.searchParams.get("to")).toBe(String(NOW_UNIX_SECONDS));
    expect(Number(firstUrl.searchParams.get("from"))).toBe(NOW_UNIX_SECONDS - 400 * 86_400);
  });
});
