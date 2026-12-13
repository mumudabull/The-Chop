// File: apps/chop-api/src/server.test.ts
// Purpose: HTTP-level tests for chop-api using Fastify's in-process `inject()`: health check (including the
// market-data freshness block), CORS policy, per-IP rate limiting, the JSON 404 shape and the error handler.

import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import type { HealthResponse } from "./routes/health.js";
import { buildServer, type ErrorResponse } from "./server.js";
import { FakeImperial } from "./test-support/fake-imperial.js";

describe("chop-api server", () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    const imperial = new FakeImperial();
    server = await buildServer(
      loadConfig({
        NODE_ENV: "test",
        CHOP_API_LOG_LEVEL: "silent",
        CHOP_API_ALLOWED_ORIGINS: "https://snibbu.fun",
        CHOP_API_RATE_LIMIT_PER_MINUTE: "10",
      }),
      { fetch: imperial.fetch, streamConnector: imperial.connector },
    );
  });

  afterEach(async () => {
    await server.close();
  });

  it("reports liveness on GET /health", async () => {
    const response = await server.inject({ method: "GET", url: "/health" });
    const body = response.json<HealthResponse>();

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(body.status).toBe("ok");
    expect(body.service).toBe("chop-api");
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
    expect(body.marketData.state).toMatch(/^(live|fallback|delayed|rate_limited|offline)$/);
  });

  it("limits requests per visitor IP and answers 429 in the JSON error shape", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await server.inject({
        method: "GET",
        url: "/health",
        remoteAddress: "203.0.113.7",
      });
      statuses.push(response.statusCode);
      if (response.statusCode === 429) {
        expect(response.json<ErrorResponse>().error.code).toBe("RATE_LIMITED");
        expect(response.headers["retry-after"]).toBeDefined();
      }
    }
    expect(statuses.slice(0, 10).every((status) => status === 200)).toBe(true);
    expect(statuses[10]).toBe(429);

    const otherVisitor = await server.inject({
      method: "GET",
      url: "/health",
      remoteAddress: "203.0.113.8",
    });
    expect(otherVisitor.statusCode).toBe(200);
  });

  it("allows configured origins", async () => {
    const response = await server.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://snibbu.fun" },
    });

    expect(response.headers["access-control-allow-origin"]).toBe("https://snibbu.fun");
  });

  it("exposes Retry-After to allowed browser origins so throttled clients can count down", async () => {
    const response = await server.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://snibbu.fun" },
    });

    expect(response.headers["access-control-expose-headers"]).toBe("Retry-After");
  });

  it("does not grant CORS to unknown origins", async () => {
    const response = await server.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://example.com" },
    });

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns a JSON error body for unknown routes", async () => {
    const response = await server.inject({ method: "GET", url: "/does-not-exist" });

    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorResponse>().error.code).toBe("NOT_FOUND");
  });

  it("echoes client errors such as schema validation failures", async () => {
    server.get(
      "/test/validated",
      {
        schema: {
          querystring: {
            type: "object",
            required: ["size"],
            properties: { size: { type: "integer" } },
          },
        },
      },
      () => ({ accepted: true }),
    );

    const response = await server.inject({ method: "GET", url: "/test/validated" });

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorResponse>().error.code).toBe("FST_ERR_VALIDATION");
  });

  it("hides internal details of server errors", async () => {
    server.get("/test/broken", () => {
      throw new Error("database password is hunter2");
    });

    const response = await server.inject({ method: "GET", url: "/test/broken" });

    expect(response.statusCode).toBe(500);
    expect(response.json<ErrorResponse>()).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Internal server error" },
    });
  });
});
