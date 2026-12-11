// File: apps/chop-api/src/config/env.test.ts
// Purpose: unit tests for chop-api environment validation: defaults, parsing, and production safeguards.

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
});
