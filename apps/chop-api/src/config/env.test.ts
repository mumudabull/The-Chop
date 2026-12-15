// File: apps/chop-api/src/config/env.test.ts
// Purpose: unit tests for chop-api environment validation: defaults, parsing, production safeguards, and the
// market-data and sign-in settings including the check that planned Imperial traffic fits the documented budget,
// and the order ticket (T6) settings: builder code and rate, default leverage cap, slippage and order timeout.

import { describe, expect, it } from "vitest";
import { ConfigValidationError, loadConfig } from "./env.js";

describe("loadConfig", () => {
  it("applies development defaults when nothing is set", () => {
    const config = loadConfig({});

    expect(config.environment).toBe("development");
    expect(config.server).toEqual({ host: "127.0.0.1", port: 8787, trustProxy: false });
    expect(config.logLevel).toBe("info");
    expect(config.cors.allowedOrigins).toEqual(["http://localhost:3000"]);
  });

  it("treats empty strings as unset", () => {
    const config = loadConfig({ CHOP_API_PORT: "", CHOP_API_LOG_LEVEL: "  " });

    expect(config.server.port).toBe(8787);
    expect(config.logLevel).toBe("info");
  });

  it("parses explicit values", () => {
    const config = loadConfig({
      NODE_ENV: "production",
      CHOP_API_HOST: "0.0.0.0",
      CHOP_API_PORT: "9000",
      CHOP_API_LOG_LEVEL: "warn",
      CHOP_API_TRUST_PROXY: "true",
      CHOP_API_ALLOWED_ORIGINS: "https://snibbu.fun, https://chop.snibbu.fun",
    });

    expect(config.environment).toBe("production");
    expect(config.server).toEqual({ host: "0.0.0.0", port: 9000, trustProxy: true });
    expect(config.logLevel).toBe("warn");
    expect(config.cors.allowedOrigins).toEqual(["https://snibbu.fun", "https://chop.snibbu.fun"]);
  });

  it("rejects an out-of-range port", () => {
    expect(() => loadConfig({ CHOP_API_PORT: "70000" })).toThrow(ConfigValidationError);
  });

  it("rejects origins that carry a path or trailing slash", () => {
    expect(() => loadConfig({ CHOP_API_ALLOWED_ORIGINS: "https://snibbu.fun/chop" })).toThrow(
      ConfigValidationError,
    );
    expect(() => loadConfig({ CHOP_API_ALLOWED_ORIGINS: "https://snibbu.fun/" })).toThrow(
      ConfigValidationError,
    );
  });

  it("requires explicit https origins in production", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/CHOP_API_ALLOWED_ORIGINS/);
    expect(() =>
      loadConfig({ NODE_ENV: "production", CHOP_API_ALLOWED_ORIGINS: "http://snibbu.fun" }),
    ).toThrow(/must use https/);
  });

  it("applies the plan's market-data defaults (markets 60 s, prices 2 s, halts 5 s)", () => {
    const config = loadConfig({});

    expect(config.marketData).toEqual({
      imperialBaseUrl: "https://api.imperial.trade",
      streamEnabled: true,
      catalogRefreshMilliseconds: 60_000,
      fallbackPriceRefreshMilliseconds: 2_000,
      haltCacheMilliseconds: 5_000,
      haltUpstreamRequestsPerMinute: 240,
    });
    expect(config.visitorRateLimit.requestsPerMinute).toBe(300);
  });

  it("applies the sign-in defaults and parses overrides", () => {
    expect(loadConfig({}).auth).toEqual({
      signInRequestsPerVisitorPerMinute: 10,
      signInUpstreamPerMinute: 25,
    });
    expect(
      loadConfig({
        CHOP_API_SIGN_IN_PER_VISITOR_PER_MINUTE: "5",
        CHOP_API_SIGN_IN_UPSTREAM_PER_MINUTE: "40",
      }).auth,
    ).toEqual({ signInRequestsPerVisitorPerMinute: 5, signInUpstreamPerMinute: 40 });
  });

  it("counts two Imperial calls per sign-in toward the server IP budget", () => {
    // 30 fallback polls + 240 halt calls + 2 x 136 sign-in calls = 542 per minute, above 540.
    expect(() => loadConfig({ CHOP_API_SIGN_IN_UPSTREAM_PER_MINUTE: "136" })).toThrow(
      /two calls per sign-in/,
    );
    // 30 + 240 + 2 x 135 = 540 fits exactly.
    expect(
      loadConfig({ CHOP_API_SIGN_IN_UPSTREAM_PER_MINUTE: "135" }).auth.signInUpstreamPerMinute,
    ).toBe(135);
  });

  it("parses market-data overrides and normalizes the Imperial URL to an origin", () => {
    const config = loadConfig({
      CHOP_API_IMPERIAL_BASE_URL: "https://api.imperial.trade/",
      CHOP_API_MARKET_STREAM_ENABLED: "false",
      CHOP_API_CATALOG_REFRESH_SECONDS: "120",
      CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS: "3",
      CHOP_API_HALT_CACHE_SECONDS: "10",
      CHOP_API_HALT_UPSTREAM_PER_MINUTE: "120",
      CHOP_API_RATE_LIMIT_PER_MINUTE: "600",
    });

    expect(config.marketData).toEqual({
      imperialBaseUrl: "https://api.imperial.trade",
      streamEnabled: false,
      catalogRefreshMilliseconds: 120_000,
      fallbackPriceRefreshMilliseconds: 3_000,
      haltCacheMilliseconds: 10_000,
      haltUpstreamRequestsPerMinute: 120,
    });
    expect(config.visitorRateLimit.requestsPerMinute).toBe(600);
  });

  it("refuses settings whose planned Imperial traffic exceeds the documented budget", () => {
    // 60 fallback polls (every 1 s) + 500 halt calls = 560 per minute, above 90% of 600.
    expect(() =>
      loadConfig({
        CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS: "1",
        CHOP_API_HALT_UPSTREAM_PER_MINUTE: "500",
      }),
    ).toThrow(/Imperial requests per minute/);
  });

  it("refuses a fallback poll slower than the regular market list refresh", () => {
    expect(() =>
      loadConfig({
        CHOP_API_CATALOG_REFRESH_SECONDS: "10",
        CHOP_API_PRICE_FALLBACK_REFRESH_SECONDS: "20",
      }),
    ).toThrow(ConfigValidationError);
  });

  it("requires an https Imperial URL in production", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        CHOP_API_ALLOWED_ORIGINS: "https://snibbu.fun",
        CHOP_API_IMPERIAL_BASE_URL: "http://127.0.0.1:9000",
      }),
    ).toThrow(/CHOP_API_IMPERIAL_BASE_URL/);
  });

  it("applies the deposit and withdraw defaults and parses overrides", () => {
    expect(loadConfig({}).funds).toEqual({
      solanaRpcUrl: "https://api.mainnet-beta.solana.com",
      transferRequestsPerVisitorPerMinute: 20,
    });
    expect(
      loadConfig({
        CHOP_API_SOLANA_RPC_URL: "http://127.0.0.1:8899",
        CHOP_API_TRANSFERS_PER_VISITOR_PER_MINUTE: "6",
      }).funds,
    ).toEqual({ solanaRpcUrl: "http://127.0.0.1:8899", transferRequestsPerVisitorPerMinute: 6 });
    expect(() => loadConfig({ CHOP_API_SOLANA_RPC_URL: "ws://127.0.0.1:8900" })).toThrow(
      /CHOP_API_SOLANA_RPC_URL/,
    );
  });

  it("requires an https Solana RPC URL in production", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        CHOP_API_ALLOWED_ORIGINS: "https://snibbu.fun",
        CHOP_API_SOLANA_RPC_URL: "http://127.0.0.1:8899",
      }),
    ).toThrow(/CHOP_API_SOLANA_RPC_URL/);
  });

  it("leaves the builder fee off and applies the order ticket defaults when nothing is set", () => {
    const config = loadConfig({});

    expect(config.trading).toEqual({
      builderCode: null,
      expectedBuilderFeeBps: null,
      defaultLeverageCap: 1_000,
      defaultSlippageBps: 100,
      orderTimeoutMilliseconds: 60_000,
    });
  });

  it("parses a builder code with its rate and normalizes the code to upper case", () => {
    const config = loadConfig({
      CHOP_API_BUILDER_CODE: "chop_main-1",
      CHOP_API_BUILDER_FEE_BPS: "2",
      CHOP_API_DEFAULT_LEVERAGE_CAP: "20",
      CHOP_API_DEFAULT_SLIPPAGE_BPS: "50",
      CHOP_API_ORDER_TIMEOUT_SECONDS: "30",
    });

    expect(config.trading).toEqual({
      builderCode: "CHOP_MAIN-1",
      expectedBuilderFeeBps: 2,
      defaultLeverageCap: 20,
      defaultSlippageBps: 50,
      orderTimeoutMilliseconds: 30_000,
    });
  });

  it("requires the builder code and its rate to be set together", () => {
    expect(() => loadConfig({ CHOP_API_BUILDER_CODE: "CHOP" })).toThrow(/CHOP_API_BUILDER_FEE_BPS/);
    expect(() => loadConfig({ CHOP_API_BUILDER_FEE_BPS: "2" })).toThrow(/CHOP_API_BUILDER_CODE/);
  });

  it("refuses builder rates above Imperial's 10 bps ceiling or finer than 0.01 bps", () => {
    expect(() =>
      loadConfig({ CHOP_API_BUILDER_CODE: "CHOP", CHOP_API_BUILDER_FEE_BPS: "10.5" }),
    ).toThrow(ConfigValidationError);
    expect(() =>
      loadConfig({ CHOP_API_BUILDER_CODE: "CHOP", CHOP_API_BUILDER_FEE_BPS: "2.005" }),
    ).toThrow(ConfigValidationError);
  });

  it("refuses builder codes with characters outside letters, digits, dash and underscore", () => {
    expect(() =>
      loadConfig({ CHOP_API_BUILDER_CODE: "CHOP CODE", CHOP_API_BUILDER_FEE_BPS: "2" }),
    ).toThrow(ConfigValidationError);
  });

  it("keeps the order timeout between 20 and 120 seconds", () => {
    expect(() => loadConfig({ CHOP_API_ORDER_TIMEOUT_SECONDS: "10" })).toThrow(
      ConfigValidationError,
    );
    expect(() => loadConfig({ CHOP_API_ORDER_TIMEOUT_SECONDS: "121" })).toThrow(
      ConfigValidationError,
    );
  });
});
