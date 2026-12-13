// File: apps/chop-api/vitest.config.ts
// Purpose: Vitest settings for chop-api unit and HTTP-injection tests. The "@the-chop/source" condition resolves
// workspace packages (such as @the-chop/imperial-client) to their TypeScript source, so tests need no prior build.

import { defineConfig } from "vitest/config";

const WORKSPACE_SOURCE_CONDITION = "@the-chop/source";

export default defineConfig({
  resolve: { conditions: [WORKSPACE_SOURCE_CONDITION] },
  ssr: { resolve: { conditions: [WORKSPACE_SOURCE_CONDITION] } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
