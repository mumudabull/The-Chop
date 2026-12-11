// File: packages/eslint-config/next.js
// Purpose: ESLint flat config for the Next.js front end: Next's Core Web Vitals rules (React, hooks,
// accessibility, Next.js specifics) layered under the shared strict TypeScript config.

import { defineConfig } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import { createTypeScriptConfig } from "./base.js";

/**
 * Creates the lint config for a Next.js App Router package.
 * @param {{ tsconfigRootDir: string }} options Directory holding the package's tsconfig.json.
 */
export function createNextConfig({ tsconfigRootDir }) {
  return defineConfig(nextCoreWebVitals, createTypeScriptConfig({ tsconfigRootDir }));
}
