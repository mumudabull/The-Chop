// File: apps/web/eslint.dev-boundary.d.ts
// Purpose: type declarations for eslint.dev-boundary.js so the TypeScript boundary test can import it.

import type { Linter } from "eslint";

export declare const developmentOnlyFileGlobs: readonly string[];
export declare const developmentOnlyImportPatterns: readonly string[];
export declare const developmentBoundaryConfig: Linter.Config[];
