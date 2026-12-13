// File: apps/chop-api/src/index.ts
// Purpose: process entry point for chop-api. Validates configuration, starts the HTTP server with the real
// Imperial transports (Node's fetch and WebSocket), and shuts it down gracefully on SIGINT/SIGTERM so the process
// manager can restart or redeploy it cleanly.

import { nodeWebSocketConnector } from "@the-chop/imperial-client";
import { ConfigValidationError, loadConfig, type ChopApiConfig } from "./config/env.js";
import { buildServer } from "./server.js";

async function main(): Promise<void> {
  let config: ChopApiConfig;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      // The logger is configured from this config, so it does not exist yet; write straight to stderr.
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const server = await buildServer(config, {
    fetch: (input, init) => fetch(input, init),
    streamConnector: nodeWebSocketConnector,
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    server.log.info({ signal }, "shutdown signal received, closing server");
    server.close().then(
      () => process.exit(0),
      (closeError: unknown) => {
        server.log.error({ err: closeError }, "error while closing server");
        process.exit(1);
      },
    );
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await server.listen({ host: config.server.host, port: config.server.port });
  server.log.info({ environment: config.environment }, "chop-api started");
}

main().catch((startupError: unknown) => {
  process.stderr.write(`chop-api failed to start: ${String(startupError)}\n`);
  process.exit(1);
});
