// File: packages/imperial-client/vitest.config.ts
// Purpose: Vitest settings for the Imperial client: unit tests with an injected fetch, plus the check that the
// committed generated types still match the committed OpenAPI snapshot.

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    environment: "node",
    // The generated-types check runs openapi-typescript over a ~290 KB spec, which can take a few seconds on a
    // cold CI runner.
    testTimeout: 30_000,
  },
});
