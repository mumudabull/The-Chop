// File: apps/chop-api/eslint.config.js
// Purpose: ESLint entry point for chop-api; applies the shared strict TypeScript config.

import { createTypeScriptConfig } from "@the-chop/eslint-config/base";

export default createTypeScriptConfig({ tsconfigRootDir: import.meta.dirname });
