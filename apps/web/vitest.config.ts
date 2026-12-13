// File: apps/web/vitest.config.ts
// Purpose: Vitest configuration for the web app's unit tests (formatters, copy helpers, token contrast and
// the development-only ESLint boundary). Resolves the "@/" alias the same way tsconfig.json does.

import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
