// File: apps/web/eslint.config.js
// Purpose: ESLint entry point for the web app; applies Next.js rules, the shared strict TypeScript config,
// and the boundary that blocks development-only gallery and fixture imports from production code.

import { createNextConfig } from "@the-chop/eslint-config/next";
import { developmentBoundaryConfig } from "./eslint.dev-boundary.js";

const webEslintConfig = [
  ...createNextConfig({ tsconfigRootDir: import.meta.dirname }),
  ...developmentBoundaryConfig,
];

export default webEslintConfig;
