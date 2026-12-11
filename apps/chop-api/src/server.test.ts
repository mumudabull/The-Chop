// File: apps/chop-api/src/server.test.ts
// Purpose: HTTP-level tests for chop-api using Fastify's in-process `inject()`: health check, CORS policy,
// the JSON 404 shape and the error handler.

import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import type { HealthResponse } from "./routes/health.js";
import { buildServer, type ErrorResponse } from "./server.js";

describe("chop-api server", () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    server = await buildServer(
      loadConfig({
        NODE_ENV: "test",
        CHOP_API_LOG_LEVEL: "silent",
        CHOP_API_ALLOWED_ORIGINS: "https://snibbu.fun",
      }),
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
  });

  it("allows configured origins", async () => {
    const response = await server.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://snibbu.fun" },
    });

    expect(response.headers["access-control-allow-origin"]).toBe("https://snibbu.fun");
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
