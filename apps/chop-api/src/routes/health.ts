// File: apps/chop-api/src/routes/health.ts
// Purpose: liveness endpoint (`GET /health`) for the reverse proxy, process manager and uptime monitoring.
// It reports only that this process is up; it deliberately does not call Imperial, so an Imperial outage
// does not make the VPS health check restart a healthy chop-api.

import type { FastifyPluginCallback } from "fastify";

export const SERVICE_NAME = "chop-api";

export interface HealthResponse {
  readonly status: "ok";
  readonly service: typeof SERVICE_NAME;
  readonly uptimeSeconds: number;
  /** Server time as an ISO 8601 UTC string. */
  readonly timestamp: string;
}

const healthResponseSchema = {
  type: "object",
  required: ["status", "service", "uptimeSeconds", "timestamp"],
  additionalProperties: false,
  properties: {
    status: { type: "string", const: "ok" },
    service: { type: "string", const: SERVICE_NAME },
    uptimeSeconds: { type: "number", minimum: 0 },
    timestamp: { type: "string", format: "date-time" },
  },
} as const;

export const healthRoutes: FastifyPluginCallback = (app, _options, done) => {
  app.get<{ Reply: HealthResponse }>(
    "/health",
    { schema: { response: { 200: healthResponseSchema } } },
    (_request, reply) => {
      void reply.header("cache-control", "no-store");
      return {
        status: "ok",
        service: SERVICE_NAME,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    },
  );
  done();
};
