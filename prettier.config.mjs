// File: prettier.config.mjs
// Purpose: single source of code-formatting rules for the whole monorepo (checked in CI via `pnpm format:check`).

/** @type {import("prettier").Config} */
const prettierConfig = {
  printWidth: 100,
  singleQuote: false,
  semi: true,
  trailingComma: "all",
};

export default prettierConfig;
