// File: apps/chop-api/vitest.config.ts
// Purpose: Vitest settings for chop-api unit and HTTP-injection tests.

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
