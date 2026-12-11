// File: packages/eslint-config/base.js
// Purpose: shared ESLint flat config for every TypeScript package: ESLint recommended rules plus
// typescript-eslint's strict, type-aware rule sets and a few project-wide conventions.

import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

/** Build output and generated files that must never be linted. */
export const ignoredPaths = ["**/dist/**", "**/.next/**", "**/coverage/**", "**/next-env.d.ts"];

/**
 * Creates the strict TypeScript lint config for one package.
 * @param {{ tsconfigRootDir: string }} options Directory holding the package's tsconfig.json,
 *   used by typescript-eslint's project service to resolve type information.
 */
export function createTypeScriptConfig({ tsconfigRootDir }) {
  return defineConfig(
    { ignores: ignoredPaths },
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: {
        parserOptions: {
          projectService: true,
          tsconfigRootDir,
        },
      },
      rules: {
        // Unions and enums must be handled exhaustively, so a new variant (for example a new regime
        // label or halt status) fails lint until every switch over it is updated.
        "@typescript-eslint/switch-exhaustiveness-check": [
          "error",
          { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true },
        ],
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
        eqeqeq: ["error", "always"],
        // Services log through their structured logger so redaction rules apply; stray console output bypasses them.
        "no-console": "error",
      },
    },
    {
      // Plain JavaScript config files are not part of any tsconfig, so type-aware rules cannot run on them.
      files: ["**/*.{js,mjs,cjs}"],
      extends: [tseslint.configs.disableTypeChecked],
    },
  );
}
