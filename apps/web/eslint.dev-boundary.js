// File: apps/web/eslint.dev-boundary.js
// Purpose: ESLint rule set that keeps development-only code (the /dev/ui gallery and its fixtures in
// src/dev) out of production code (passdown 2.9 U0). Any import of src/dev from a file outside src/dev or a
// ".dev.tsx" route is a lint error, so fixtures can never be wired into a shipped screen.

/** Files allowed to import development-only modules. */
export const developmentOnlyFileGlobs = ["src/dev/**", "src/app/**/*.dev.tsx"];

/** Import patterns that resolve into src/dev, through the "@/" alias or a relative path. */
export const developmentOnlyImportPatterns = [
  "@/dev",
  "@/dev/**",
  "**/src/dev",
  "**/src/dev/**",
  "**/dev/fixtures/**",
  "**/dev/gallery/**",
  "../dev",
  "../dev/**",
  "../../dev/**",
  "../../../dev/**",
  "./dev/**",
];

const restrictionMessage =
  "Development-only code (src/dev: gallery and fixtures) may only be imported from src/dev or a .dev.tsx route. Production code must never use fixtures.";

/** Flat config entries: the restriction for every file, then an exemption for development-only files. */
export const developmentBoundaryConfig = [
  {
    files: ["**/*.{ts,tsx,js,mjs,cjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [{ group: developmentOnlyImportPatterns, message: restrictionMessage }],
        },
      ],
    },
  },
  {
    files: developmentOnlyFileGlobs,
    rules: {
      "no-restricted-imports": "off",
    },
  },
];
