// File: apps/web/scripts/e2e-support/fake-pyth-benchmarks-server.mjs
// Purpose: a local stand-in for the Pyth Pro History API, used only by scripts/e2e-chop-index.mjs so the
// CHOP Index browser test needs no network. It answers GET /v1/fixed_rate@200ms/history (resolution D,
// bearer key required) with deterministic daily candles in Pyth's TradingView response shape,
// shaped so the seven markets land in different grades and regimes (a range, a climb, a fall, a shock
// day). Equities skip weekends like the real feed. POST /__failing-symbols with a JSON array of Pyth
// symbols makes those symbols answer 503, to test partial and full outages. Never shipped with the app.

import http from "node:http";

const SECONDS_PER_DAY = 86_400;

/** Small deterministic PRNG (mulberry32) so every run draws the same candles. */
function createRandom(seedText) {
  let seed = 0;
  for (const character of seedText) {
    seed = (Math.imul(seed, 31) + character.charCodeAt(0)) >>> 0;
  }
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let mixed = seed;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Per-symbol shape of the last 60 days. `pattern` picks how closes move; `shockLastFinishedDay` adds a
 * one-day jump on the latest finished day to produce a Dodo day.
 */
const SYMBOL_PROFILES = {
  "Crypto.BTC/USD": { startPrice: 96_000, pattern: "range", isEquity: false },
  "Crypto.ETH/USD": { startPrice: 3_400, pattern: "climb", isEquity: false },
  "Crypto.SOL/USD": { startPrice: 210, pattern: "fall", isEquity: false },
  "Equity.US.SPY/USD": { startPrice: 640, pattern: "loose-range", isEquity: true },
  "Equity.US.QQQ/USD": { startPrice: 560, pattern: "drift", isEquity: true },
  "Equity.US.NVDA/USD": {
    startPrice: 182,
    pattern: "range",
    isEquity: true,
    shockLastFinishedDay: true,
  },
  "Equity.US.TSLA/USD": { startPrice: 410, pattern: "climb", isEquity: true },
};

function isWeekend(dayStartUnixSeconds) {
  const weekday = new Date(dayStartUnixSeconds * 1000).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** Builds candles from `fromUnixSeconds` to `toUnixSeconds` (inclusive of today's forming candle). */
function buildCandles(pythSymbol, fromUnixSeconds, toUnixSeconds) {
  const profile = SYMBOL_PROFILES[pythSymbol];
  if (profile === undefined) {
    return null;
  }
  const random = createRandom(pythSymbol);
  const firstDay = Math.floor(fromUnixSeconds / SECONDS_PER_DAY) * SECONDS_PER_DAY;
  const lastDay = Math.floor(toUnixSeconds / SECONDS_PER_DAY) * SECONDS_PER_DAY;
  const totalDays = Math.round((lastDay - firstDay) / SECONDS_PER_DAY);
  let lastFinishedDay = lastDay - SECONDS_PER_DAY;
  while (profile.isEquity && isWeekend(lastFinishedDay)) {
    lastFinishedDay -= SECONDS_PER_DAY;
  }
  const candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  let previousClose = profile.startPrice;
  for (let dayOffset = 0; dayOffset <= totalDays; dayOffset += 1) {
    const dayStart = firstDay + dayOffset * SECONDS_PER_DAY;
    if (profile.isEquity && isWeekend(dayStart)) {
      continue;
    }
    const daysBeforeEnd = totalDays - dayOffset;
    const noise = (random() - 0.5) * 0.012;
    let dailyReturn;
    if (daysBeforeEnd > 60) {
      dailyReturn = (random() - 0.5) * 0.03;
    } else if (profile.pattern === "climb") {
      dailyReturn = 0.011 + noise;
    } else if (profile.pattern === "fall") {
      dailyReturn = -0.012 + noise;
    } else if (profile.pattern === "drift") {
      dailyReturn = (dayOffset % 3 === 0 ? -0.01 : 0.009) + noise;
    } else if (profile.pattern === "loose-range") {
      dailyReturn = (dayOffset % 2 === 0 ? 0.012 : -0.01) + noise * 0.5;
    } else {
      dailyReturn = (dayOffset % 2 === 0 ? 0.014 : -0.014) + noise * 0.3;
    }
    if (profile.shockLastFinishedDay === true && dayStart === lastFinishedDay) {
      dailyReturn = 0.11;
    }
    const open = previousClose;
    const close = open * (1 + dailyReturn);
    const high = Math.max(open, close) * (1 + random() * 0.004);
    const low = Math.min(open, close) * (1 - random() * 0.004);
    candles.t.push(dayStart);
    candles.o.push(open);
    candles.h.push(high);
    candles.l.push(low);
    candles.c.push(close);
    candles.v.push(0);
    previousClose = close;
  }
  return candles;
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

/** Channel path the fake serves; the browser test points CHOP_CANDLES_BASE_URL at origin + this. */
export const FAKE_PYTH_CHANNEL_PATH = "/v1/fixed_rate@200ms";

/**
 * Starts the fake on 127.0.0.1:`port`. Every history request must carry `Bearer ${expectedApiKey}`, like
 * the real API since 2026-07-24. Returns its origin, a request counter and a close function.
 */
export async function startFakePythBenchmarks(port, expectedApiKey) {
  let failingSymbols = new Set();
  let historyRequestCount = 0;
  const server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url ?? "/", `http://127.0.0.1:${String(port)}`);
    if (request.method === "POST" && requestUrl.pathname === "/__failing-symbols") {
      let requestBody = "";
      request.on("data", (chunk) => {
        requestBody += String(chunk);
      });
      request.on("end", () => {
        failingSymbols = new Set(JSON.parse(requestBody));
        sendJson(response, 200, { failingSymbols: [...failingSymbols] });
      });
      return;
    }
    if (request.method !== "GET" || requestUrl.pathname !== `${FAKE_PYTH_CHANNEL_PATH}/history`) {
      sendJson(response, 404, { s: "error", errmsg: "not found" });
      return;
    }
    historyRequestCount += 1;
    if (request.headers["authorization"] !== `Bearer ${expectedApiKey}`) {
      sendJson(response, 401, { s: "error", errmsg: "missing or invalid API key" });
      return;
    }
    const pythSymbol = requestUrl.searchParams.get("symbol") ?? "";
    if (failingSymbols.has(pythSymbol)) {
      sendJson(response, 503, { s: "error", errmsg: "unavailable" });
      return;
    }
    if (requestUrl.searchParams.get("resolution") !== "D") {
      sendJson(response, 400, { s: "error", errmsg: "only D is served here" });
      return;
    }
    const candles = buildCandles(
      pythSymbol,
      Number(requestUrl.searchParams.get("from")),
      Number(requestUrl.searchParams.get("to")),
    );
    if (candles === null) {
      sendJson(response, 200, { s: "no_data" });
      return;
    }
    sendJson(response, 200, { s: "ok", ...candles });
  });
  await new Promise((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    readHistoryRequestCount: () => historyRequestCount,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}
