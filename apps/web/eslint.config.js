// File: apps/web/eslint.config.js
// Purpose: ESLint entry point for the web app; applies Next.js rules plus the shared strict TypeScript config.

import { createNextConfig } from "@the-chop/eslint-config/next";

export default createNextConfig({ tsconfigRootDir: import.meta.dirname });
