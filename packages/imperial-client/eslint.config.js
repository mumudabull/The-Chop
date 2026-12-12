// File: packages/imperial-client/eslint.config.js
// Purpose: ESLint entry point for @the-chop/imperial-client; applies the shared strict TypeScript config and
// skips the machine-generated Imperial types, which are regenerated rather than edited by hand.

import { createTypeScriptConfig } from "@the-chop/eslint-config/base";

export default [
  // src/generated/imperial.ts is produced by `pnpm gen:imperial` from Imperial's OpenAPI spec. Its style is
  // owned by openapi-typescript; it is still type-checked by `tsc` like every other file.
  { ignores: ["src/generated/**"] },
  ...createTypeScriptConfig({ tsconfigRootDir: import.meta.dirname }),
];
